// Text-only proof of the two shipped command files (Requirement 3.5, 3.6): the entry's typed form in
// each convention's own shape, taking `$ARGUMENTS`, carrying a non-empty description, naming no verb
// the table does not carry, carrying no verb table of its own, and - for the Claude file - carrying
// exactly the documented frontmatter set recorded before the asset was written.
//
// The gate command of each convention is proved beside its entry (Requirements 14.2 and 14.5): the
// opencode file pins the reviewing agent and asks for a child session in its frontmatter, the claude
// file carries the recorded set and dispatches in its own text, and both take `$ARGUMENTS` and carry
// no verb table.
//
// The files are assets, not code, so nothing here executes what they document. The verbs are read
// from the shipped table, which is the only list of them.

import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseFrontmatter } from '../src/frontmatter.js';
import { verbCommands } from '../src/verbs.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OPENCODE = path.join(ROOT, 'assets', 'commands', 'opencode', 'speclevel.md');
const CLAUDE = path.join(ROOT, 'assets', 'commands', 'claude', 'speclevel.md');
const OPENCODE_GATE = path.join(ROOT, 'assets', 'commands', 'opencode', 'speclevel-review.md');
const CLAUDE_GATE = path.join(ROOT, 'assets', 'commands', 'claude', 'speclevel-review.md');
const MEASUREMENT = path.join(
  ROOT, 'specs', 'verb-surface', 'measurements', 'claude-command-form.md',
);

// Requirement 14.5's sentence, verbatim: a body that is empty and a body that dispatches to nothing in
// particular both fail the check.
const CLAUDE_DISPATCH =
  'Dispatch this review to the speclevel-review agent through the Task tool and return its one verdict line.';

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
const opencodeGate = load(OPENCODE_GATE, 'the opencode gate command');
const claudeGate = load(CLAUDE_GATE, 'the claude gate command');
const gateAssets = [opencodeGate, claudeGate];

// The specification is a planning artefact: a checkout cut from master carries no `specs/` at all, so
// a test that reads the corpus skips with that path, exactly as the other corpus tests do. A checkout
// that does carry the corpus must carry the measurement too: the form was verified before the asset
// was written, and a document absent from the corpus is the defect the rule exists to catch.
const CORPUS = path.join(ROOT, 'specs');
const CORPUS_MISSING = existsSync(CORPUS) ? false : 'the specification corpus is absent: specs/';

/** Every word the body tells the reader to run as a `speclevel <verb>` command. */
function namedVerbs(body) {
  return [...body.matchAll(/\bspeclevel\s+([a-z][a-z0-9-]*)/g)].map((match) => match[1]);
}

test('every command asset declares a description, takes $ARGUMENTS, names only known verbs and carries no verb table', () => {
  for (const asset of assets) {
    assert.ok(asset.front.ok, `${asset.label}: the file opens with a frontmatter block`);
    assert.ok(
      (asset.front.fields.description ?? '').trim().length > 0,
      `${asset.label}: the description is present and non-empty`,
    );
    assert.ok(asset.body.includes('$ARGUMENTS'), `${asset.label}: the body takes $ARGUMENTS`);
    assert.match(asset.body, /^# /m, `${asset.label}: the body opens on a heading`);

    const named = namedVerbs(asset.body);
    assert.ok(named.length > 0, `${asset.label}: the file names at least one command`);
    for (const verb of named) {
      assert.ok(VERBS.has(verb), `${asset.label}: the file names "${verb}", which the table does not carry`);
    }
    assert.ok(
      asset.body.includes('speclevel resolve'),
      `${asset.label}: a first word that is no verb goes to the resolution`,
    );
    assert.ok(asset.body.includes('first word'), `${asset.label}: the first word decides between the two routes`);
    assert.ok(asset.body.includes('entry skill'), `${asset.label}: the body dispatches through the entry skill`);

    const rows = asset.body
      .split('\n')
      .filter((line) => line.trimStart().startsWith('|'));
    for (const row of rows) {
      const rowVerbs = [...VERBS].filter((verb) =>
        new RegExp(`(^|[^\\p{L}\\p{N}_-])${verb}(?![\\p{L}\\p{N}_-])`, 'u').test(row),
      );
      assert.ok(
        rowVerbs.length < 2,
        `${asset.label}: the row "${row.trim()}" carries a verb list: ${rowVerbs.join(', ')}`,
      );
    }
    assert.match(asset.body, /carries no verb list of its own/);
  }
});

cases("the two command files carry one body, in each convention own frontmatter (+2)", {
  "the two command files carry one body, in each convention own frontmatter": () => {
  const normalize = (text) => text.trim().replace(/\r\n/g, '\n');
  assert.equal(
    normalize(opencode.body),
    normalize(claude.body),
    'the convention changes the frontmatter, not the instruction',
  );
},
  "the opencode file carries the description field only": () => {
  assert.deepEqual(Object.keys(opencode.front.fields).sort(), ['description']);
},
  "the opencode gate command pins the reviewing agent and asks for a child session": () => {
  assert.ok(opencodeGate.front.ok, 'the gate command opens with a frontmatter block');
  assert.deepEqual(
    Object.keys(opencodeGate.front.fields).sort(),
    ['agent', 'description', 'subagent'],
    'the gate command carries the description, the agent and the child-session request and no other field',
  );
  assert.equal(opencodeGate.front.fields.agent, 'speclevel-review', 'the field names the reviewing agent');
  assert.equal(opencodeGate.front.fields.subagent, 'true', 'the field requests a child session');
  assert.ok(
    (opencodeGate.front.fields.description ?? '').trim().length > 0,
    'the palette lists the gate command with a description',
  );
},
});


test('the claude file carries exactly the documented set the measurement records', {
  skip: CORPUS_MISSING,
}, () => {
  assert.ok(
    existsSync(MEASUREMENT),
    'the measurement is missing: specs/verb-surface/measurements/claude-command-form.md',
  );
  const measured = read(MEASUREMENT);

  // The page's own table records every frontmatter field and whether a `.claude/commands/` file
  // accepts it: the rows marked `yes` are the set the asset may carry. A field the table marks `no`
  // (`name`, `paths`) or does not print at all is not a field this command can have.
  const documented = [...measured.matchAll(/^\|\s*`([a-z][a-z0-9_-]*)`\s*\|\s*(yes|no)\b/gm)]
    .filter((match) => match[2] === 'yes')
    .map((match) => match[1]);
  assert.ok(documented.length > 0, 'the measurement carries the page table of command fields');

  const carried = measured.match(/^carried:\s*(.+)$/m);
  assert.ok(carried, 'the measurement states the set the asset carries on a "carried:" line');
  const expected = carried[1].split(',').map((name) => name.trim()).filter(Boolean).sort();
  const actual = Object.keys(claude.front.fields).sort();
  assert.deepEqual(actual, expected, 'the asset keys equal the recorded set and no more');
  for (const key of actual) {
    assert.ok(
      documented.includes(key),
      `the asset carries "${key}", which the measurement does not name as a command field`,
    );
  }
  assert.ok(!actual.includes('name'), 'a command file takes no name field');
  assert.ok(!actual.includes('paths'), 'a command file takes no paths field');
  assert.deepEqual(
    Object.keys(claudeGate.front.fields).sort(),
    expected,
    'the gate command carries the same recorded set and no agent field, whatever the page lists',
  );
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


cases("the claude gate command carries the two recorded fields and no third one (+2)", {
  "the claude gate command carries the two recorded fields and no third one": () => {
  assert.deepEqual(
    Object.keys(claudeGate.front.fields).sort(),
    ['argument-hint', 'description'],
    'the gate command carries the description and the argument hint, and no agent field',
  );
  assert.ok(
    (claudeGate.front.fields['argument-hint'] ?? '').includes('<spec>'),
    'the hint shows what the argument is',
  );
  assert.ok(
    !Object.hasOwn(claudeGate.front.fields, 'agent'),
    'the page lists an agent field for a command without saying what it does, so the isolation travels in the body',
  );
},
  "the claude gate command dispatches in the sentence the requirement quotes": () => {
  assert.ok(claudeGate.body.includes('$ARGUMENTS'), 'the body takes $ARGUMENTS');
  assert.ok(
    claudeGate.body.includes(CLAUDE_DISPATCH),
    'the body names the installed agent, the subagent tool and the one verdict line, verbatim',
  );
  assert.notEqual(
    claudeGate.body.replace(/\r\n/g, '\n').trim(),
    opencodeGate.body.replace(/\r\n/g, '\n').trim(),
    'the claude command carries the dispatch its harness needs instead of the opencode body',
  );
},
  "the command assets stay inside the repository boundaries: no Cyrillic": () => {
  // The closed forbidden-name list is asserted over every tracked file by test/packaging.test.js.
  for (const asset of [...assets, ...gateAssets]) {
    assert.doesNotMatch(asset.text, /[\u0400-\u04FF]/u, `${asset.label} carries Cyrillic`);
  }
},
});


test('the command assets route free text through the entry skill and carry no stale only-mapping claim', () => {
  const entry = read(path.join(ROOT, 'assets', 'skills', 'entry', 'SKILL.md'));
  for (const asset of assets) {
    assert.ok(asset.body.includes('speclevel resolve'), `${asset.label}: free text reaches the resolve helper`);
    assert.ok(asset.body.includes('entry skill'), `${asset.label}: free text follows the entry skill`);
    assert.doesNotMatch(
      asset.text,
      /the only mapping|classify nothing yourself/i,
      `${asset.label}: the stale only-mapping rule is gone`,
    );
  }
  assert.match(entry, /explicit general decision table/i, 'the entry carries the general decision table');
  assert.doesNotMatch(
    entry,
    /the only mapping|classify nothing yourself/i,
    'the entry drops the stale only-mapping rule',
  );
  assert.match(entry, /never falls back to `new`/, 'the entry forbids the new/heavy fallback');
});

test('every gate command asset asks for one read-only round and carries no verb table of its own', () => {
  for (const asset of gateAssets) {
    assert.ok(asset.front.ok, `${asset.label}: the file opens with a frontmatter block`);
    assert.ok(
      (asset.front.fields.description ?? '').trim().length > 0,
      `${asset.label}: the description is present and non-empty`,
    );
    assert.ok(asset.body.includes('$ARGUMENTS'), `${asset.label}: the body takes $ARGUMENTS`);
    assert.match(asset.body, /^# /m, `${asset.label}: the body opens on a heading`);
    assert.match(asset.body, /read-only/i, `${asset.label}: the round is read-only`);
    assert.match(asset.body, /append/i, `${asset.label}: the round is appended to the specification`);
    assert.match(asset.body, /one verdict line/i, `${asset.label}: the answer is one verdict line`);

    assert.equal(asset.body.includes('|'), false, `${asset.label}: the gate command carries no table row of any kind`);
    assert.equal(
      [...asset.body.matchAll(/\bspeclevel\s+([a-z][a-z0-9-]*)/g)].length,
      0,
      `${asset.label}: the gate command runs no other verb: the review is the round it starts`,
    );
  }
});
