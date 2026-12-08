// Text-only proof of the two shipped command files (Requirement 3.5, 3.6): the entry's typed form in
// each convention's own shape, taking `$ARGUMENTS`, carrying a non-empty description, naming no verb
// the table does not carry, carrying no verb table of its own, and - for the Claude file - carrying
// exactly the documented frontmatter set recorded before the asset was written.
//
// The files are assets, not code, so nothing here executes what they document. The verbs are read
// from the shipped table, which is the only list of them.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseFrontmatter } from '../src/frontmatter.js';
import { verbCommands } from '../src/verbs.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OPENCODE = path.join(ROOT, 'assets', 'commands', 'opencode', 'speclevel.md');
const CLAUDE = path.join(ROOT, 'assets', 'commands', 'claude', 'speclevel.md');
const MEASUREMENT = path.join(
  ROOT, 'specs', 'verb-surface', 'measurements', 'claude-command-form.md',
);

// The vendor's frontmatter table for a skill, minus `name` and `paths` - the two fields the page says
// a `.claude/commands/` file does not accept. Recorded in the measurement before the asset existed.
const DOCUMENTED = [
  'description', 'when_to_use', 'argument-hint', 'arguments', 'disable-model-invocation',
  'user-invocable', 'allowed-tools', 'disallowed-tools', 'model', 'effort', 'context', 'agent',
  'background', 'hooks', 'shell', 'metadata', 'license', 'compatibility',
];

const VERBS = new Set(verbCommands());

/** Read the asset as text with one normalised line ending, so a CRLF checkout reads like an LF one. */
function read(file) {
  return readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

function load(file, label) {
  assert.ok(existsSync(file), `${label} must exist at ${path.relative(ROOT, file)}`);
  const text = read(file);
  const front = parseFrontmatter(text);
  return { file, label, text, front, body: text.slice(front.bodyStart) };
}

const opencode = load(OPENCODE, 'the opencode command file');
const claude = load(CLAUDE, 'the claude command file');
const assets = [opencode, claude];

// The specification is a planning artefact: a checkout cut from master has no specs/, so the one test
// that reads the measurement skips with the missing path instead of failing the suite.
const MEASURED = (() => {
  try {
    return { text: read(MEASUREMENT), missing: null };
  } catch {
    return {
      text: null,
      missing: 'the measurement is absent: specs/verb-surface/measurements/claude-command-form.md',
    };
  }
})();

/** Every word the body tells the reader to run as a `speclevel <verb>` command. */
function namedVerbs(body) {
  return [...body.matchAll(/\bspeclevel\s+([a-z][a-z0-9-]*)/g)].map((match) => match[1]);
}

for (const asset of assets) {
  test(`${asset.label} declares a description and takes $ARGUMENTS`, () => {
    assert.ok(asset.front.ok, 'the file opens with a frontmatter block');
    assert.ok(
      (asset.front.fields.description ?? '').trim().length > 0,
      'the description is present and non-empty',
    );
    assert.ok(asset.body.includes('$ARGUMENTS'), 'the body takes $ARGUMENTS');
    assert.match(asset.body, /^# /m, 'the body opens on a heading');
  });

  test(`${asset.label} names no verb the table does not carry`, () => {
    const named = namedVerbs(asset.body);
    assert.ok(named.length > 0, 'the file names at least one command');
    for (const verb of named) {
      assert.ok(VERBS.has(verb), `the file names "${verb}", which the table does not carry`);
    }
    assert.ok(
      asset.body.includes('speclevel resolve'),
      'a first word that is no verb goes to the resolution',
    );
    assert.ok(asset.body.includes('first word'), 'the first word decides between the two routes');
    assert.ok(asset.body.includes('entry skill'), 'the body dispatches through the entry skill');
  });

  test(`${asset.label} carries no verb table of its own`, () => {
    const rows = asset.body
      .split('\n')
      .filter((line) => line.trimStart().startsWith('|'));
    for (const row of rows) {
      const named = [...VERBS].filter((verb) =>
        new RegExp(`(^|[^\\p{L}\\p{N}_-])${verb}(?![\\p{L}\\p{N}_-])`, 'u').test(row),
      );
      assert.ok(
        named.length < 2,
        `the row "${row.trim()}" carries a verb list: ${named.join(', ')}`,
      );
    }
    assert.match(asset.body, /carries no verb list of its own/);
  });
}

test('the two command files carry one body, in each convention own frontmatter', () => {
  const normalize = (text) => text.trim().replace(/\r\n/g, '\n');
  assert.equal(
    normalize(opencode.body),
    normalize(claude.body),
    'the convention changes the frontmatter, not the instruction',
  );
});

test('the opencode file carries the description field only', () => {
  assert.deepEqual(Object.keys(opencode.front.fields).sort(), ['description']);
});

test('the claude file carries exactly the documented set the measurement records', {
  skip: MEASURED.missing || false,
}, () => {
  const measured = MEASURED.text;
  const carried = measured.match(/^carried:\s*(.+)$/m);
  assert.ok(carried, 'the measurement states the set the asset carries on a "carried:" line');
  const expected = carried[1].split(',').map((name) => name.trim()).filter(Boolean).sort();
  const actual = Object.keys(claude.front.fields).sort();
  assert.deepEqual(actual, expected, 'the asset keys equal the recorded set and no more');
  for (const key of actual) {
    assert.ok(DOCUMENTED.includes(key), `"${key}" is in the documented command-file field set`);
    assert.ok(measured.includes(key), `the measurement names the carried field "${key}"`);
  }
  assert.ok(!actual.includes('name'), 'a command file takes no name field');
  assert.ok(!actual.includes('paths'), 'a command file takes no paths field');
  assert.ok(
    measured.includes('https://code.claude.com/docs/en/skills'),
    'the measurement records the page the form came from',
  );
  assert.ok(
    measured.includes('https://raw.githubusercontent.com/ericbuess/claude-code-docs/main/docs/skills.md'),
    'the measurement records the copy that was actually read',
  );
  assert.match(measured, /2026-12-09/, 'the measurement records the day it was read');
});

test('the command assets stay inside the repository boundaries: no Cyrillic', () => {
  // The closed forbidden-name list is asserted over every tracked file by test/packaging.test.js.
  for (const asset of assets) {
    assert.doesNotMatch(asset.text, /[\u0400-\u04FF]/u, `${asset.label} carries Cyrillic`);
  }
});
