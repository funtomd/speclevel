// The installed surface: `check` judges the files an install leaves in a project by their own
// frontmatter (`contracts/cli.md`, "The installed-asset findings"). The paths are the ones the
// convention rows name, so a project with nothing installed reports nothing and a foreign skill of
// that project's own is never judged.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';

import { AGENTS } from '../../src/agents/conventions.js';
import { createMemoryTree } from '../../src/tree.js';
import { INSTALLED_SKILLS, checkAssets, installedAssets } from '../../src/checker/assets.js';
import { chatCommandFile, chatCommandRows } from '../../src/verbs.js';

function skill({ name = '', description = 'One internal reference.' } = {}) {
  const lines = ['---'];
  if (name !== '') lines.push(`name: ${name}`);
  if (description !== '') lines.push(`description: ${description}`);
  lines.push('---', '', '# A skill', '');
  return lines.join('\n');
}

function command({ description = 'Run one verb.' } = {}) {
  const lines = ['---'];
  if (description !== '') lines.push(`description: ${description}`);
  lines.push('---', '', '# /speclevel', '');
  return lines.join('\n');
}

// Every file a full install of all three conventions writes, with valid frontmatter.
function fullInstall() {
  const files = {};
  for (const convention of AGENTS) {
    for (const name of INSTALLED_SKILLS) {
      files[`${convention.skillsDir}/${name}/SKILL.md`] = skill({ name });
    }
    files[`${convention.agentsDir}/speclevel-review.md`] = skill({ name: 'speclevel-review' });
    if (convention.commandsDir !== null) {
      files[`${convention.commandsDir}/speclevel.md`] = command();
      files[`${convention.commandsDir}/speclevel-review.md`] = command();
      for (const row of chatCommandRows()) {
        files[`${convention.commandsDir}/${chatCommandFile(row)}`] = command({ description: row.summary });
      }
    }
  }
  return files;
}

const codes = (findings) => findings.map((finding) => finding.code);

cases("the installed set is the six skills, the agent and the two assets plus one command per verb of each convention (+2)", {
  "the installed set is the six skills, the agent and the two assets plus one command per verb of each convention": () => {
  const paths = installedAssets();
  const generated = chatCommandRows();
  const withCommands = AGENTS.filter((row) => row.commandsDir !== null);
  const byKind = {
    skill: paths.filter((row) => row.path.endsWith('/SKILL.md')).length,
    agent: paths.filter((row) => row.path.endsWith('speclevel-review.md') && row.path.includes('/agents/')).length,
    command: paths.filter((row) => row.path.endsWith('/commands/speclevel.md')).length,
    gate: paths.filter((row) => row.path.endsWith('/commands/speclevel-review.md')).length,
    verb: paths.filter((row) =>
      generated.some((verb) => row.path.endsWith(`/commands/${chatCommandFile(verb)}`)),
    ).length,
  };

  assert.equal(byKind.skill, AGENTS.length * INSTALLED_SKILLS.length);
  assert.equal(byKind.agent, AGENTS.length);
  // codex owns no command directory, so only the two conventions that do carry a command file.
  assert.equal(byKind.command, withCommands.length);
  assert.equal(byKind.gate, withCommands.length, 'the gate command is judged beside the entry command');
  assert.equal(byKind.verb, withCommands.length * generated.length, 'every verb row has one command per command directory');
  for (const convention of withCommands) {
    const commands = paths
      .map((row) => row.path)
      .filter((path) => path.startsWith(`${convention.commandsDir}/`));
    assert.equal(commands.length, generated.length + 2, `${convention.id}: two assets and one generated command per verb`);
    assert.ok(commands.includes(`${convention.commandsDir}/speclevel-review.md`), 'the gate command keeps its path');
  }
  assert.deepEqual(
    paths.map((row) => row.path),
    [...paths.map((row) => row.path)].sort(),
    'the paths are read in a stable order',
  );
},
  "a full install reports nothing": () => {
  assert.deepEqual(checkAssets({ tree: createMemoryTree(fullInstall()) }), []);
},
  "a project with nothing installed reports nothing and does not throw": () => {
  assert.deepEqual(checkAssets({ tree: createMemoryTree({ 'README.md': '# Nothing\n' }) }), []);
  assert.deepEqual(checkAssets({ tree: createMemoryTree({}) }), []);
  assert.deepEqual(checkAssets({}), []);
},
});



cases("a skill with no frontmatter block is ASSET_NO_FRONTMATTER at line 1 and is not judged twice (+2)", {
  "a skill with no frontmatter block is ASSET_NO_FRONTMATTER at line 1 and is not judged twice": () => {
  for (const convention of AGENTS) {
    const tree = createMemoryTree({
      [`${convention.skillsDir}/speclevel-format/SKILL.md`]: '# The format reference\n',
    });
    const findings = checkAssets({ tree });

    assert.deepEqual(codes(findings), ['ASSET_NO_FRONTMATTER'], convention.id);
    assert.equal(findings[0].severity, 'critical');
    assert.equal(findings[0].file, `${convention.skillsDir}/speclevel-format/SKILL.md`);
    assert.equal(findings[0].line, 1);
  }
},
  "an agent with no frontmatter block is ASSET_NO_FRONTMATTER too": () => {
  const findings = checkAssets({
    tree: createMemoryTree({ '.claude/agents/speclevel-review.md': '# Reviewing\n' }),
  });
  assert.deepEqual(codes(findings), ['ASSET_NO_FRONTMATTER']);
  assert.equal(findings[0].file, '.claude/agents/speclevel-review.md');
},
  "a skill's frontmatter without a name is ASSET_NO_NAME, and its description is still checked": () => {
  const absent = checkAssets({
    tree: createMemoryTree({ '.opencode/skills/speclevel/SKILL.md': skill({}) }),
  });
  assert.deepEqual(codes(absent), ['ASSET_NO_NAME']);
  assert.equal(absent[0].severity, 'critical');
  assert.equal(absent[0].line, null);

  const empty = checkAssets({
    tree: createMemoryTree({ '.opencode/skills/speclevel/SKILL.md': skill({ name: '   ' }) }),
  });
  assert.deepEqual(codes(empty), ['ASSET_NO_NAME'], 'an empty name is no name');
},
});



cases("an agent's frontmatter is judged for a name, a command's is not (+2)", {
  "an agent's frontmatter is judged for a name, a command's is not": () => {
  const agent = checkAssets({
    tree: createMemoryTree({ '.opencode/agents/speclevel-review.md': skill({}) }),
  });
  assert.deepEqual(codes(agent), ['ASSET_NO_NAME']);

  const bare = checkAssets({
    tree: createMemoryTree({ '.opencode/commands/speclevel.md': command() }),
  });
  assert.deepEqual(bare, [], 'a command carries no name; its stem is the name');
},
  "a skill, an agent or a command without a description is ASSET_NO_DESCRIPTION": () => {
  const paths = [
    '.opencode/skills/speclevel-author/SKILL.md',
    '.claude/agents/speclevel-review.md',
    '.claude/commands/speclevel.md',
    '.opencode/commands/speclevel-status.md',
  ];
  for (const path of paths) {
    const text = path.endsWith('.md') && path.includes('/commands/')
      ? command({ description: '' })
      : skill({ name: 'speclevel-author', description: '' });
    const findings = checkAssets({ tree: createMemoryTree({ [path]: text }) });
    assert.deepEqual(codes(findings), ['ASSET_NO_DESCRIPTION'], path);
    assert.equal(findings[0].severity, 'critical');
    assert.equal(findings[0].file, path);
  }
},
  "the gate command is judged by the same rules as the entry command": () => {
  const graded = checkAssets({
    tree: createMemoryTree({ '.claude/commands/speclevel-review.md': command({ description: '' }) }),
  });
  assert.deepEqual(codes(graded), ['ASSET_NO_DESCRIPTION'], 'a gate command without a description is a finding');
  assert.equal(graded[0].severity, 'critical');
  assert.equal(graded[0].file, '.claude/commands/speclevel-review.md');

  const blocked = checkAssets({
    tree: createMemoryTree({ '.opencode/commands/speclevel-review.md': '# /speclevel-review\n' }),
  });
  assert.deepEqual(codes(blocked), ['ASSET_NO_FRONTMATTER'], 'a gate command with no block is a finding too');
  assert.equal(blocked[0].line, 1);
},
});



// Requirement 14.6: a project installed before the gate command existed holds every other file and
// none of that one, so it reports nothing new - the checker reads what is on disk and never asks the
// install record what a release would have written.
cases("a project installed before the gate command existed reports nothing (+2)", {
  "a project installed before the gate command existed reports nothing": () => {
  const files = fullInstall();
  delete files['.opencode/commands/speclevel-review.md'];
  delete files['.claude/commands/speclevel-review.md'];
  assert.deepEqual(checkAssets({ tree: createMemoryTree(files) }), []);
},
  "the project's own skill of another name is never judged": () => {
  const findings = checkAssets({
    tree: createMemoryTree({
      '.opencode/skills/mine/SKILL.md': '# My own skill\n',
      '.claude/commands/mine.md': '# Mine\n',
    }),
  });
  assert.deepEqual(findings, []);
},
  "codex receives no command path, so a file there is not read": () => {
  const findings = checkAssets({
    tree: createMemoryTree({ '.codex/commands/speclevel.md': '# No description\n' }),
  });
  assert.deepEqual(findings, []);
},
});



cases("a file the tool cannot read is E_IO, never a finding (+1)", {
  "a file the tool cannot read is E_IO, never a finding": () => {
  const tree = {
    read() {
      const error = new Error('permission denied');
      throw error;
    },
  };
  assert.throws(() => checkAssets({ tree }), (error) => {
    assert.equal(error.code, 'E_IO');
    assert.equal(error.exit, 2);
    assert.match(error.message, /cannot read/);
    return true;
  });
},
  "findings are ordered by file, then code": () => {
  const findings = checkAssets({
    tree: createMemoryTree({
      '.opencode/skills/speclevel/SKILL.md': '# no block\n',
      '.claude/commands/speclevel.md': command({ description: '' }),
      '.claude/agents/speclevel-review.md': skill({}),
    }),
  });
  assert.deepEqual(codes(findings), ['ASSET_NO_NAME', 'ASSET_NO_DESCRIPTION', 'ASSET_NO_FRONTMATTER']);
  assert.deepEqual(
    findings.map((finding) => finding.file),
    ['.claude/agents/speclevel-review.md', '.claude/commands/speclevel.md', '.opencode/skills/speclevel/SKILL.md'],
  );
},
});
