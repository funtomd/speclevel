// One walk over the shipped tree (Requirement 9.2, contracts/skills.md "What a shipped asset
// declares"): a model reads an asset's own frontmatter before a person reads the asset, so a skill or
// an agent without a non-empty `name` and `description`, a command without a non-empty `description`,
// and a library skill without its `invocation` value are assets no agent lists.
//
// The walk names no shipped file by hand, so a sixth asset is covered the day it lands. It reads the
// shipped tree only: the installed tree is `check`'s subject, and neither test reads the other's.

import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseFrontmatter } from '../src/frontmatter.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ASSETS = path.join(ROOT, 'assets');
const KINDS = ['skills', 'agents', 'commands'];
const INVOCATIONS = ['user', 'internal'];

/** Every file under `directory`, recursively and in a stable order. */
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

/**
 * The declaration faults of one asset, each naming the file and what it lacks. `kind` is the asset
 * family (`skills`, `agents`, `commands`); a skill of the library also carries its invocation axis.
 */
function problemsFor(kind, file, label = file) {
  const { fields, ok } = parseFrontmatter(readFileSync(file).toString('utf8'));
  if (!ok) return [`${label}: no frontmatter block`];

  const problems = [];
  const described = (name) => (fields[name] ?? '').trim().length > 0;
  if (kind !== 'commands') {
    if (!described('name')) problems.push(`${label}: an empty or missing name`);
  }
  if (!described('description')) problems.push(`${label}: an empty or missing description`);
  if (kind === 'skills' && !INVOCATIONS.includes(fields.invocation)) {
    problems.push(`${label}: no invocation value (user or internal)`);
  }
  return problems;
}

function shipped(kind) {
  return walk(path.join(ASSETS, kind));
}

function relative(file) {
  return path.relative(ROOT, file).split(path.sep).join('/');
}

cases("every shipped skill, agent and command advertises itself (+1)", {
  "every shipped skill, agent and command advertises itself": () => {
  const files = KINDS.flatMap((kind) => shipped(kind).map((file) => ({ kind, file })));
  assert.ok(files.length >= 9, `the walk read ${files.length} shipped assets`);
  const problems = files.flatMap(({ kind, file }) => problemsFor(kind, file, relative(file)));
  assert.deepEqual(problems, [], `every shipped asset declares itself:\n${problems.join('\n')}`);
},
  "the walk fails a file that declares nothing and a block missing its name": () => {
  const base = mkdtempSync(path.join(tmpdir(), 'speclevel-assets-'));
  const bare = path.join(base, 'skills', 'bare', 'SKILL.md');
  const nameless = path.join(base, 'skills', 'nameless', 'SKILL.md');
  mkdirSync(path.dirname(bare), { recursive: true });
  mkdirSync(path.dirname(nameless), { recursive: true });
  writeFileSync(bare, '# A heading and nothing else\n');
  writeFileSync(nameless, '---\ndescription: a skill with no name\ninvocation: internal\n---\n\n# Body\n');

  assert.deepEqual(problemsFor('skills', bare), [`${bare}: no frontmatter block`]);
  assert.deepEqual(problemsFor('skills', nameless), [`${nameless}: an empty or missing name`]);
},
});

// The shipped tree may hold no bare file on the day the test runs, so the rule is also proved against
// the two shapes the base `execute-spec.md` had: a heading with no block, and a block missing its name.
