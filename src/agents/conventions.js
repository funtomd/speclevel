// Agent conventions and the one managed block speclevel keeps in an instruction file.
//
// This module is data plus pure functions: the caller owns the disk. Resolution asks a supplied
// `rootExists(pathRelativeToProjectRoot)` instead of touching the filesystem, so the command that
// installs a convention decides what "exists" means and this module stays testable without a disk.

import { CliError } from '../exit.js';

export const MANAGED_START = '<!-- speclevel:start -->';
export const MANAGED_END = '<!-- speclevel:end -->';

// The three supported agent integrations. A convention is a row, never a branch: adding one is
// another entry here, and every function below reads the list.
//
// `commandsDir` is the directory whose `*.md` files the agent lists as slash commands. opencode and
// claude have one; codex has no slash command surface at all, and `null` says so rather than a
// directory `init` would create for nothing.
export const AGENTS = Object.freeze([
  Object.freeze({
    id: 'opencode',
    instructionsFile: 'AGENTS.md',
    skillsDir: '.opencode/skills',
    agentsDir: '.opencode/agents',
    commandsDir: '.opencode/commands',
  }),
  Object.freeze({
    id: 'claude',
    instructionsFile: 'CLAUDE.md',
    skillsDir: '.claude/skills',
    agentsDir: '.claude/agents',
    commandsDir: '.claude/commands',
  }),
  Object.freeze({
    id: 'codex',
    instructionsFile: 'AGENTS.md',
    skillsDir: '.codex/skills',
    agentsDir: '.codex/agents',
    commandsDir: null,
  }),
]);

const BY_ID = new Map(AGENTS.map((row) => [row.id, row]));

// The instruction the managed block carries. Every convention receives the same text; the only
// difference is the skill path, so the block cannot drift between agents.
const MANAGED_BLOCK_LINES = Object.freeze([
  '## Specifications with speclevel',
  '',
  '- Specifications live under `specs/`: `intent.md`, `architecture.md`, `contracts/`, `tasks.md`, `grill.md` and `review.md`. Never copy a specification file into this directory.',
  '- Read the skill at `{skill}` before authoring, executing or reviewing a specification.',
  '- Run `speclevel check` before handing work back; every finding prints as `file:line CODE message`.',
  '- Claim a task with `speclevel claim <spec> <task>` and close it with `speclevel done <spec> <task>`. A task whose title begins with `[M]` is manual: no agent may claim, complete or release it.',
]);

/** The convention row of an id, or null when the id names no convention. */
export function byId(id) {
  const row = BY_ID.get(id);
  return row === undefined ? null : row;
}

// The parent directory of a skills directory: `.opencode/skills` -> `.opencode`. That parent is what
// `auto` tests for, because an agent directory may be empty and still be the user's choice.
function agentDirOf(skillsDir) {
  const cut = skillsDir.lastIndexOf('/');
  return cut === -1 ? skillsDir : skillsDir.slice(0, cut);
}

/**
 * The conventions to install.
 *
 * `requested` is `auto`, `all`, `none` or one convention id. `auto` installs every convention whose
 * agent directory exists, or the opencode convention when none does; `all` returns every row;
 * `none` returns an empty list; an explicit id returns that one row. An unknown id is a usage error,
 * because a typo must not silently install nothing.
 */
export function resolveConventions({ requested = 'auto', rootExists } = {}) {
  if (requested === 'none') {
    return [];
  }
  if (requested === 'all') {
    return AGENTS.slice();
  }
  if (requested === 'auto') {
    const exists = typeof rootExists === 'function' ? rootExists : () => false;
    const installed = AGENTS.filter((row) => exists(agentDirOf(row.skillsDir)) === true);
    if (installed.length > 0) {
      return installed;
    }
    return [byId('opencode')];
  }

  const row = byId(requested);
  if (row === null) {
    throw new CliError('E_USAGE', `unknown agent convention '${requested}'`);
  }
  return [row];
}

/** The instruction text of a convention's managed block; identical apart from the skill path. */
export function managedBlock(conventionId) {
  const row = byId(conventionId);
  if (row === null) {
    throw new CliError('E_USAGE', `unknown agent convention '${conventionId}'`);
  }
  const skill = `${row.skillsDir}/speclevel/SKILL.md`;
  return MANAGED_BLOCK_LINES.map((line) => line.replaceAll('{skill}', skill)).join('\n');
}

// A block argument is instruction text, not markers: trailing newlines are dropped so the rendered
// block always ends at the closing marker, and CRLF is normalised before the caller's line ending is
// reapplied.
function blockBody(block) {
  const text = block === null || block === undefined ? '' : String(block);
  return text.replace(/\r\n/g, '\n').replace(/^\n+/, '').replace(/\n+$/, '');
}

// Complete blocks after the one that was just replaced are dropped: the text carries exactly one
// managed block, and no byte outside a block is touched.
function dropExtraBlocks(text) {
  let rest = text;
  let search = 0;
  for (;;) {
    const start = rest.indexOf(MANAGED_START, search);
    if (start === -1) {
      return rest;
    }
    const end = rest.indexOf(MANAGED_END, start + MANAGED_START.length);
    if (end === -1) {
      return rest;
    }
    let cut = end + MANAGED_END.length;
    if (rest[cut] === '\r') {
      cut += 1;
    }
    if (rest[cut] === '\n') {
      cut += 1;
    }
    rest = rest.slice(0, start) + rest.slice(cut);
    search = start;
  }
}

/**
 * `text` with exactly one managed block.
 *
 * An existing block is replaced in place, between its markers, so every byte outside it is
 * preserved; a text without a block receives one, separated by a blank line. The markers always
 * stand on their own lines, and the same block applied twice leaves the text unchanged.
 */
export function upsertManagedBlock(text, block) {
  const source = typeof text === 'string' ? text : '';
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = blockBody(block).split('\n');
  const rendered = [MANAGED_START, ...lines, MANAGED_END].join(eol);

  const start = source.indexOf(MANAGED_START);
  const end = start === -1 ? -1 : source.indexOf(MANAGED_END, start + MANAGED_START.length);

  if (start === -1 || end === -1) {
    if (source === '') {
      return `${rendered}${eol}`;
    }
    const separator = source.endsWith('\n') ? eol : `${eol}${eol}`;
    return `${source}${separator}${rendered}${eol}`;
  }

  const before = source.slice(0, start);
  const after = dropExtraBlocks(source.slice(end + MANAGED_END.length));
  return `${before}${rendered}${after}`;
}
