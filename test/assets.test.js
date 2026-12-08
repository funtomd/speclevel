// The shipped text assets: line endings and skill frontmatter. A package packed from a Windows
// checkout must install the same LF skill as one packed anywhere else, and a skill without a closed
// frontmatter block never loads, so both are judged against the bytes the package carries.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ASSETS = path.join(ROOT, 'assets');
const SKILLS = path.join(ASSETS, 'skills');

function walk(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...walk(full));
    } else if (entry.isFile()) {
      files.push(full);
    }
  }
  return files.sort();
}

function relative(file) {
  return path.relative(ROOT, file).split(path.sep).join('/');
}

// `.md` is the text set of the package: the logos are vector assets, not text a command writes.
function textAssets() {
  return walk(ASSETS).filter((file) => file.endsWith('.md'));
}

// Every skill source the package installs: the per-convention `SKILL.md` copies and the one-file
// skills beside them. A skill is identified by its frontmatter block, so a missing or unclosed block
// is a skill the runtime ignores whatever its text says.
function skillAssets() {
  return walk(SKILLS).filter((file) => {
    const inside = path.relative(SKILLS, file).split(path.sep).join('/');
    return path.basename(file) === 'SKILL.md' || !inside.includes('/');
  });
}

function frontmatterOf(text) {
  const lines = text.split('\n');
  assert.equal(lines[0], '---', 'the block must open on the first line');
  const close = lines.indexOf('---', 1);
  assert.ok(close > 1, 'the block must close on its own line');
  const fields = new Map();
  for (const line of lines.slice(1, close)) {
    const match = line.match(/^([A-Za-z][\w-]*):[ \t]*(.*)$/);
    if (match) {
      fields.set(match[1], match[2].trim());
    }
  }
  return { close, fields };
}

test('every shipped text asset carries no carriage return', () => {
  const files = textAssets();
  assert.ok(files.length > 20, `the walk read ${files.length} text assets`);
  const offenders = files.filter((file) => readFileSync(file).includes(0x0d));
  assert.deepEqual(offenders.map(relative), [], 'every asset is LF');
});

test('every skill asset opens with a named, described and closed frontmatter block', () => {
  const files = skillAssets();
  assert.ok(files.length >= 6, `the walk read ${files.length} skill assets`);
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    const { close, fields } = frontmatterOf(text);
    assert.ok((fields.get('name') ?? '').length > 0, `${relative(file)} names the skill`);
    assert.ok((fields.get('description') ?? '').length > 0, `${relative(file)} describes the skill`);
    const heading = text
      .split('\n')
      .findIndex((line, index) => index > close && /^#{1,6} /.test(line));
    assert.ok(heading !== -1, `${relative(file)} carries a heading`);
    assert.ok(close < heading, `${relative(file)} closes the block before its first heading`);
  }
});
