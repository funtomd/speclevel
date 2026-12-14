// The outside-root scan: a specification lives under the root the project configures, and `check`
// scans no other directory of the tree. The finding is reported for a path the user names on
// purpose — `speclevel check .opencode/specs/a` — and for nothing else (Requirement 10).

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';

import { createMemoryTree } from '../../src/tree.js';
import { isArtifactPath, scanLocations } from '../../src/checker/location.js';

function scan(files, path) {
  return scanLocations(createMemoryTree(files), { specsDir: 'specs', path });
}

cases("a run with no named path scans nothing, whatever the tree holds (+2)", {
  "a run with no named path scans nothing, whatever the tree holds": () => {
  assert.deepEqual(
    scan({
      '.opencode/specs/a/intent.md': '# Intent\n',
      '.opencode/specs/a/tasks.md': '# Tasks\n',
      '.kiro/specs/b/tasks.md': '# Tasks\n',
      'docs/tasks.md': '# Tasks\n',
      'src/checker/tasks.js': 'export const x = 1;\n',
    }),
    [],
  );
},
  "a named path outside the root reports the artifacts inside it": () => {
  const findings = scan({
    '.opencode/specs/a/intent.md': '# Intent\n',
    '.opencode/specs/a/tasks.md': '# Tasks\n',
  }, '.opencode/specs/a');

  assert.deepEqual(findings.map((finding) => finding.file), [
    '.opencode/specs/a/intent.md',
    '.opencode/specs/a/tasks.md',
  ]);
  assert.equal(findings[0].code, 'SPEC_OUTSIDE_ROOT');
  assert.equal(findings[0].severity, 'critical');
  assert.equal(findings[0].line, null);
  assert.match(findings[0].message, /lives outside specs\//);
},
  "a named path that is one artifact file is reported by its own name": () => {
  const findings = scan({ 'docs/tasks.md': '# Tasks\n' }, 'docs/tasks.md');

  assert.deepEqual(findings.map((finding) => finding.file), ['docs/tasks.md']);
  assert.equal(findings[0].code, 'SPEC_OUTSIDE_ROOT');
},
});



cases("the agent configuration roots are exempt even when named (+2)", {
  "the agent configuration roots are exempt even when named": () => {
  assert.deepEqual(
    scan({
      '.opencode/agents/tasks.md': '# Tasks\n',
      '.opencode/skills/demo/SKILL.md': '# Skill\n',
    }, '.opencode/agents'),
    [],
  );
  assert.deepEqual(scan({ '.claude/agents/review.md': '# Review\n' }, '.claude'), []);
},
  "the specification root itself is never scanned": () => {
  assert.deepEqual(
    scan({
      'specs/demo/intent.md': '# Intent\n',
      'specs/demo/contracts/core.md': '# Contract\n',
      'specs/_template/tasks.md': '# Tasks\n',
    }, 'specs'),
    [],
  );
},
  "an artifact family is recognised by its owning directory": () => {
  assert.equal(isArtifactPath('contracts/core.md'), true);
  assert.equal(isArtifactPath('specs/demo/amendments/001-fix.md'), true);
  assert.equal(isArtifactPath('docs/tasks.md'), true);
  assert.equal(isArtifactPath('docs/brief.md'), true);
  assert.equal(isArtifactPath('src/checker/tasks.js'), false);
  assert.equal(isArtifactPath('assets/blocks/task.md'), false);
  assert.equal(isArtifactPath('README.md'), false);
},
});



test('findings sort by file and the generated trees are skipped inside the named path', () => {
  const findings = scan({
    'docs/z/intent.md': '# Intent\n',
    'docs/a/grill.md': '# Grill\n',
    'docs/node_modules/pkg/intent.md': '# Intent\n',
    'docs/dist/tasks.md': '# Tasks\n',
  }, 'docs');

  assert.deepEqual(findings.map((finding) => finding.file), ['docs/a/grill.md', 'docs/z/intent.md']);
});
