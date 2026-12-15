import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { readText } from '../src/fs-utils.js';
import { parseFrontmatter } from '../src/frontmatter.js';

test('readText strips a leading UTF-8 BOM and the frontmatter still parses', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-bom-'));
  try {
    const bomFile = path.join(dir, 'intent.md');
    writeFileSync(bomFile, '\uFEFF---\nstatus: approved\n---\n\n# Intent\n', 'utf8');
    const text = readText(bomFile);
    assert.equal(text.startsWith('\uFEFF'), false);
    assert.equal(text.startsWith('---'), true);
    const parsed = parseFrontmatter(text);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.fields.status, 'approved');

    const plainFile = path.join(dir, 'plain.md');
    writeFileSync(plainFile, '---\nstatus: draft\n---\n', 'utf8');
    assert.equal(readText(plainFile), '---\nstatus: draft\n---\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
