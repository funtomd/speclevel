// The invocation axis of the skill set, and the format text as an internal reference.
//
// Requirement 3.1: exactly one skill of the library is user-invocable, every other skill carries the
// internal flag and says in its own text that it is reached only through a verb. Requirement 5.4: the
// format text is installed as one of those internal skills, not as a second entry.
//
// The body assertions that the three per-convention copies carried - the artifact set, the marker rows,
// the wave graph heading and its edges, the verification section, the fourteen command forms, the `[M]`
// title literal and the English rule - move here with the text, over the one internal format skill. The
// copies themselves leave the tree in the installer task, and this file reads the shipped sources of the
// install (`assets/skills/entry/SKILL.md` and `assets/skills/internal/*/SKILL.md`), never the copies.

import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { verbRows } from '../src/verbs.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CLI = path.join(ROOT, 'bin', 'speclevel.js');
const SKILLS_ROOT = path.join(ROOT, 'assets', 'skills');
const ENTRY = path.join(SKILLS_ROOT, 'entry', 'SKILL.md');
const INTERNAL_ROOT = path.join(SKILLS_ROOT, 'internal');
const FORMAT = path.join(INTERNAL_ROOT, 'speclevel-format', 'SKILL.md');

// The three assets this unit moves into the namespace. The walk below is generic, so a fourth internal
// skill is judged the day it lands; these three are named because they are this unit's outputs.
const MOVED = ['speclevel-format', 'speclevel-execute', 'speclevel-review'];

function read(file) {
  return readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

// The frontmatter block and the body of a skill, split at the closing fence.
function splitSkill(file) {
  const text = read(file);
  const lines = text.split('\n');
  assert.equal(lines[0], '---', `${path.relative(ROOT, file)} opens on the frontmatter fence`);
  const close = lines.indexOf('---', 1);
  assert.ok(close > 1, `${path.relative(ROOT, file)} closes its frontmatter on its own line`);
  const fields = new Map();
  for (const line of lines.slice(1, close)) {
    const match = /^([A-Za-z][\w-]*):[ \t]*(.*)$/.exec(line);
    if (match !== null) {
      fields.set(match[1], match[2].trim());
    }
  }
  return { file, fields, body: lines.slice(close + 1).join('\n'), lines, close };
}

// Every skill the library installs, as the layout contract names it: the entry under its product name
// and one directory per internal skill. The per-convention copies of the base entry are not installed
// by this tool - the installer task removes them - so they are no part of this walk.
function installedSkills() {
  const skills = [{ kind: 'entry', name: 'speclevel', file: ENTRY }];
  for (const entry of readdirSync(INTERNAL_ROOT, { withFileTypes: true })) {
    if (!entry.isDirectory()) {
      continue;
    }
    skills.push({
      kind: 'internal',
      name: entry.name,
      file: path.join(INTERNAL_ROOT, entry.name, 'SKILL.md'),
    });
  }
  return skills;
}

const SKILLS = installedSkills();

cases("the three moved skills exist at their namespaced paths (+2)", {
  "the three moved skills exist at their namespaced paths": () => {
  for (const name of MOVED) {
    const file = path.join(INTERNAL_ROOT, name, 'SKILL.md');
    assert.ok(existsSync(file), `assets/skills/internal/${name}/SKILL.md must exist`);
  }
},
  "every installed skill carries the header shape: a closed frontmatter block and one heading": () => {
  for (const skill of SKILLS) {
    const { fields, lines, close, file } = splitSkill(skill.file);
    assert.ok((fields.get('name') ?? '').length > 0, `${path.relative(ROOT, file)} names the skill`);
    assert.ok(
      (fields.get('description') ?? '').length > 0,
      `${path.relative(ROOT, file)} describes the skill`,
    );
    assert.equal(
      lines.filter((line) => line.startsWith('invocation:')).length,
      1,
      `${path.relative(ROOT, file)} carries exactly one invocation value`,
    );
    const heading = lines.findIndex((line, index) => index > close && /^# /.test(line));
    assert.notEqual(heading, -1, `${path.relative(ROOT, file)} carries a level-one heading`);
    assert.ok(
      lines.slice(close + 1, heading).every((line) => line.trim() === ''),
      `${path.relative(ROOT, file)} puts a blank line between the block and the heading`,
    );
  }
},
  "exactly one installed skill is user-invocable, and it is the entry": () => {
  const user = SKILLS.filter((skill) => splitSkill(skill.file).fields.get('invocation') === 'user');
  assert.deepEqual(
    user.map((skill) => skill.kind),
    ['entry'],
    'the entry is the only skill of the library that carries `user`',
  );
  for (const skill of SKILLS.filter((entry) => entry.kind === 'entry')) {
    assert.equal(splitSkill(skill.file).fields.get('name'), 'speclevel', 'the entry carries the product name');
  }
},
});



cases("every internal skill carries the internal flag and says it is reached only through a verb (+2)", {
  "every internal skill carries the internal flag and says it is reached only through a verb": () => {
  const internal = SKILLS.filter((skill) => skill.kind === 'internal');
  assert.ok(internal.length >= 3, `the walk read ${internal.length} internal skills`);
  for (const skill of internal) {
    const { fields, body, file } = splitSkill(skill.file);
    const where = path.relative(ROOT, file);
    assert.equal(fields.get('invocation'), 'internal', `${where} carries invocation: internal`);
    assert.notEqual(fields.get('invocation'), 'user', `${where} never claims the user axis`);
    assert.equal(fields.get('name'), skill.name, `${where} is named after its directory`);
    assert.ok(
      fields.get('name').startsWith('speclevel-'),
      `${where} is namespaced with the product name`,
    );
    assert.ok(/internal\s+reference/i.test(body), `${where} states that it is an internal reference`);
    assert.ok(/reached only through/i.test(body), `${where} says it is reached only through a verb`);
  }
},
  "the three moved skills say in their own text that they are never an entry": () => {
  for (const name of MOVED) {
    const { body, file } = splitSkill(path.join(INTERNAL_ROOT, name, 'SKILL.md'));
    assert.ok(/never an entry/i.test(body), `${path.relative(ROOT, file)} says it is never an entry`);
  }
},
  "no internal skill takes the entry's name": () => {
  for (const skill of SKILLS.filter((entry) => entry.kind === 'internal')) {
    assert.notEqual(skill.name, 'speclevel', 'an internal skill is never named like the entry');
    assert.notEqual(splitSkill(skill.file).fields.get('name'), 'speclevel');
  }
},
});



// What `init` installs, read from the installer itself rather than from the asset tree: the dry run
// prints one `plan: created` line per file, and a skill is the directory whose `SKILL.md` it plans to
// write. The entry installs under the product name `speclevel` and the internal skills under their
// namespaced directories, so the directory name is the skill name the installer writes. The set is
// the installer's plan and nothing else: a skill the library ships but no convention installs is a
// skill nobody gets, and that is a defect for the two rules below to report rather than a name the
// union with the asset tree can hide.
let installedNames;
function installedSkillNames() {
  if (installedNames === undefined) {
    installedNames = readInstalledSkillNames();
  }
  return installedNames;
}

function readInstalledSkillNames() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-install-'));
  try {
    const dry = spawnSync(process.execPath, [CLI, '--dir', dir, 'init', '--dry-run'], {
      encoding: 'utf8',
    });
    assert.equal(dry.status, 0, `init --dry-run failed: ${(dry.stderr ?? '').trim()}`);
    const names = new Set();
    for (const line of dry.stdout.split(/\r?\n/)) {
      const match = /^plan: created .*\/skills\/([^/]+)\/SKILL\.md$/.exec(line);
      if (match !== null) {
        names.add(match[1]);
      }
    }
    return names;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// The skills the library ships: the entry, and one directory per internal skill that carries its
// `SKILL.md`.
function shippedSkillNames() {
  const names = new Set(['speclevel']);
  for (const entry of readdirSync(INTERNAL_ROOT, { withFileTypes: true })) {
    if (entry.isDirectory() && existsSync(path.join(INTERNAL_ROOT, entry.name, 'SKILL.md'))) {
      names.add(entry.name);
    }
  }
  return names;
}

// The rows whose skill the installer never writes. A row with no skill is not judged: a verb that
// dispatches nothing names nothing, and the clause is about a name that is promised, not about a
// promise the row does not make.
function rowsNamingUnknownSkill(rows, installed) {
  return rows.filter((row) => typeof row.skill === 'string' && !installed.has(row.skill));
}

cases("every skill a verb names is a skill the library installs (+2)", {
  "every skill a verb names is a skill the library installs": () => {
  const installed = installedSkillNames();
  assert.ok(installed.size >= 2, `the installer writes ${installed.size} skills`);
  for (const name of ['speclevel-author', 'speclevel-execute', 'speclevel-review']) {
    assert.ok(installed.has(name), `the ${name} skill installs under its contracted name`);
  }
  assert.deepEqual(
    rowsNamingUnknownSkill(verbRows(), installed).map((row) => `${row.verb}: ${row.skill}`),
    [],
    'a row names a skill the installer never writes',
  );
},
  "every shipped skill is a skill the library installs": () => {
  const installed = installedSkillNames();
  const missing = [...shippedSkillNames()].filter((name) => !installed.has(name));
  assert.deepEqual(missing, [], 'the library ships a skill no convention installs');
},
  "the author skill ships under its namespace and the bare-named copy is retired": () => {
  assert.ok(
    existsSync(path.join(INTERNAL_ROOT, 'speclevel-author', 'SKILL.md')),
    'assets/skills/internal/speclevel-author/SKILL.md must exist',
  );
  assert.equal(
    existsSync(path.join(SKILLS_ROOT, 'author-spec.md')),
    false,
    'assets/skills/author-spec.md must not survive as a second copy',
  );
},
});

// The rule above only bites when a verb names a skill; a skill the library ships and no convention
// installs is the same defect one step earlier, and it would reach the person as a dispatch line
// whose skill is absent. So every shipped skill is installed too, and the two sets are one set.

// The author is shipped at the namespaced path the layout contract names, and it is the one skill
// this block moves: the bare-named file it replaces is gone rather than a second copy.

// The rule above is only a rule if the membership test rejects a name outside the set, so it is
// proved on a name no install writes: a row carrying one is a row that fails, and a row carrying an
// installed name or none passes. Without this the assertion is a restatement of whatever the table
// happens to hold, which is how it passed while every row carried `skill: null`.
cases("a row naming a skill the installer does not write fails the rule (+2)", {
  "a row naming a skill the installer does not write fails the rule": () => {
  const installed = installedSkillNames();
  assert.deepEqual(
    rowsNamingUnknownSkill([{ verb: 'ghost', skill: 'speclevel-ghost' }], installed)
      .map((row) => row.verb),
    ['ghost'],
    'the rule must reject a skill outside the installed set',
  );
  assert.deepEqual(rowsNamingUnknownSkill([{ verb: 'spec', skill: 'speclevel-author' }], installed), []);
  assert.deepEqual(rowsNamingUnknownSkill([{ verb: 'status', skill: null }], installed), []);
},
  "the format skill holds the artifact set, the markers and the evidence writers": () => {
  const { body } = splitSkill(FORMAT);
  for (const artifact of [
    'intent.md',
    'architecture.md',
    'contracts/<domain>.md',
    'tasks.md',
    'grill.md',
    'review.md',
  ]) {
    assert.ok(body.includes(artifact), `the format names ${artifact}`);
  }
  for (const marker of ['`[ ]`', '`[~]`', '`[x]`']) {
    assert.ok(body.includes(marker), `the format names the ${marker} marker`);
  }
  assert.match(body, /written only by `claim`,\s+`done` and `release`/);
},
  "the format skill carries the wave graph heading and both kinds of edge": () => {
  const { body } = splitSkill(FORMAT);
  assert.ok(body.includes('## Task Dependency Graph'), 'the graph heading is written literally');
  assert.ok(body.includes('dependsOn'), 'the format explains a wave dependency');
  assert.ok(body.includes('"after"'), 'the format explains an after edge');
  assert.ok(body.includes('"waves"'), 'the format shows the waves array');
},
});



cases("the format skill carries the verification section and the bundle command (+2)", {
  "the format skill carries the verification section and the bundle command": () => {
  const { body } = splitSkill(FORMAT);
  assert.ok(body.includes('## Verification'), 'the verification section is written literally');
  assert.ok(body.includes('speclevel context <spec>'), 'the bundle command is spelled out');
},
  "the manual marker is a title prefix in the format, never a marker row": () => {
  const { body } = splitSkill(FORMAT);
  assert.equal(/\|\s*`\[M\]`\s*\|/.test(body), false, 'the format lists no [M] marker row');
  assert.ok(body.includes('- [ ] 7. [M] Title'), 'the manual task line is written literally');
  assert.ok(
    body.includes('`[M]` starts the title, never the checkbox'),
    'the format says [M] starts the title',
  );
},
  "the format skill names every command form and stays English": () => {
  const { body } = splitSkill(FORMAT);
  for (const form of [
    'speclevel --version',
    'speclevel --help',
    'speclevel init',
    'speclevel new',
    'speclevel check',
    'speclevel status',
    'speclevel start',
    'speclevel ship',
    'speclevel context',
    'speclevel plan',
    'speclevel baseline',
    'speclevel claim',
    'speclevel done',
    'speclevel release',
  ]) {
    assert.ok(body.includes(form), `the format must name ${form}`);
  }
  assert.ok(body.includes('--json'), 'the format names the machine-readable flag');
  assert.equal(/[\u0400-\u04FF]/.test(body), false, 'the format carries no Cyrillic');
},
});
