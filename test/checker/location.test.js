// The outside-root scan: a specification artifact outside the one root that may
// hold a specification is `SPEC_OUTSIDE_ROOT` at `critical`, except where the
// format declares a file to be agent configuration or a bundled template
// (Requirement 10).

import test from 'node:test';
import assert from 'node:assert/strict';

import { createMemoryTree } from '../../src/tree.js';
import { isArtifactPath, scanLocations } from '../../src/checker/location.js';

function scan(files) {
  return scanLocations(createMemoryTree(files), { specsDir: 'specs' });
}

test('an artifact under an agent directory that is not a configuration root is reported', () => {
  const findings = scan({
    '.opencode/x/intent.md': '# Intent\n',
  });

  assert.equal(findings.length, 1);
  assert.equal(findings[0].code, 'SPEC_OUTSIDE_ROOT');
  assert.equal(findings[0].severity, 'critical');
  assert.equal(findings[0].file, '.opencode/x/intent.md');
  assert.equal(findings[0].line, null);
});

test('the agent configuration roots are exempt', () => {
  assert.deepEqual(
    scan({
      '.opencode/agents/tasks.md': '# Tasks\n',
      '.opencode/skills/demo/SKILL.md': '# Skill\n',
      '.claude/agents/review.md': '# Review\n',
      '.codex/skills/x/SKILL.md': '# Skill\n',
    }),
    [],
  );
});

test('the bundled template set is exempt', () => {
  assert.deepEqual(
    scan({
      'assets/templates/intent.md': '# Intent\n',
      'assets/templates/tasks.md': '# Tasks\n',
      'assets/templates/contracts/example.md': '# Contract\n',
    }),
    [],
  );
});

test('the test fixture tree is exempt', () => {
  assert.deepEqual(
    scan({
      'test/fixtures/x/review.md': '# Review\n',
      'test/fixtures/y/tasks.md': '# Tasks\n',
      'test/fixtures/z/contracts/core.md': '# Contract\n',
    }),
    [],
  );
});

test('a specification-looking file outside the root is reported', () => {
  const findings = scan({
    'docs/tasks.md': '# Tasks\n',
  });

  assert.equal(findings.length, 1);
  assert.equal(findings[0].code, 'SPEC_OUTSIDE_ROOT');
  assert.equal(findings[0].file, 'docs/tasks.md');
});

test('a brief outside the root is reported like any other artifact', () => {
  const findings = scan({
    'docs/brief.md': '# Brief: demo\n',
  });

  assert.equal(findings.length, 1);
  assert.equal(findings[0].code, 'SPEC_OUTSIDE_ROOT');
  assert.equal(findings[0].file, 'docs/brief.md');
  assert.equal(isArtifactPath('brief.md'), true);
  assert.equal(isArtifactPath('specs/demo/brief.md'), true);
});

test('the specification root itself is never scanned', () => {
  assert.deepEqual(
    scan({
      'specs/demo/intent.md': '# Intent\n',
      'specs/demo/contracts/core.md': '# Contract\n',
      'specs/_template/tasks.md': '# Tasks\n',
    }),
    [],
  );
});

test('an artifact family is recognised by its owning directory', () => {
  assert.equal(isArtifactPath('contracts/core.md'), true);
  assert.equal(isArtifactPath('specs/demo/amendments/001-fix.md'), true);
  assert.equal(isArtifactPath('docs/tasks.md'), true);
  assert.equal(isArtifactPath('src/checker/tasks.js'), false);
  assert.equal(isArtifactPath('assets/blocks/task.md'), false);
  assert.equal(isArtifactPath('README.md'), false);
});

test('findings sort by file and the generated trees are skipped', () => {
  const findings = scan({
    'node_modules/pkg/intent.md': '# Intent\n',
    'dist/tasks.md': '# Tasks\n',
    'z/intent.md': '# Intent\n',
    'a/grill.md': '# Grill\n',
  });

  assert.deepEqual(findings.map((finding) => finding.file), ['a/grill.md', 'z/intent.md']);
});
