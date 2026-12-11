// Agent conventions and the one managed block speclevel keeps in an instruction file.
//
// This module is data plus pure functions: the caller owns the disk. The detection asks the probes
// `src/agents/detect.js` receives instead of touching the filesystem, so the command that installs a
// convention decides what "exists" means and this module stays testable without a disk.

import { CliError } from '../exit.js';

// The block's own pair. A project that carries the base release's pair is one block, not two: the
// old region is replaced in place and its markers rewritten (`contracts/skills.md`, "A block a
// previous install wrote").
export const MANAGED_START = '<!-- speclevel:entry:start -->';
export const MANAGED_END = '<!-- speclevel:entry:end -->';
export const LEGACY_START = '<!-- speclevel:start -->';
export const LEGACY_END = '<!-- speclevel:end -->';

// The three supported agent integrations. A convention is a row, never a branch: adding one is
// another entry here, and every function below reads the list.
//
// `commandsDir` is the directory whose `*.md` files the agent lists as slash commands. opencode and
// claude have one; codex has no slash command surface at all, and `null` says so rather than a
// directory `init` would create for nothing.
//
// `binary` is the name the execution path is asked for by the detection, beside the directories the
// row already carries, so the third source is a field of this table and not a second list.
//
// `instructionsFiles` is both files every convention writes, in this order: the agent may be any of
// the three, so a rule that depends on a detected directory is a rule deleting a directory can lose.
export const AGENTS = Object.freeze([
  Object.freeze({
    id: 'opencode',
    binary: 'opencode',
    instructionsFiles: Object.freeze(['AGENTS.md', 'CLAUDE.md']),
    skillsDir: '.opencode/skills',
    agentsDir: '.opencode/agents',
    commandsDir: '.opencode/commands',
  }),
  Object.freeze({
    id: 'claude',
    binary: 'claude',
    instructionsFiles: Object.freeze(['AGENTS.md', 'CLAUDE.md']),
    skillsDir: '.claude/skills',
    agentsDir: '.claude/agents',
    commandsDir: '.claude/commands',
  }),
  Object.freeze({
    id: 'codex',
    binary: 'codex',
    instructionsFiles: Object.freeze(['AGENTS.md', 'CLAUDE.md']),
    skillsDir: '.codex/skills',
    agentsDir: '.codex/agents',
    commandsDir: null,
  }),
]);

const BY_ID = new Map(AGENTS.map((row) => [row.id, row]));

// The instruction the managed block carries. Every convention receives the same text; the only
// difference is the skill path, so the block cannot drift between agents. The last line is a fact
// about the machine, so the caller adds it only while the command is missing.
const MANAGED_BLOCK_LINES = Object.freeze([
  '## Specifications',
  '',
  'Specification work goes through the verbs of `speclevel`: `spec`, `task`, `fix`, `go`, `review`, `plan`, `next`, `status`. The entry skill is installed at `{skill}`; run the verb, and when it names a skill, load that skill and no other. The `speclevel-*` skills are internal and are never loaded without a verb naming them. Writing a specification, a brief or a task plan by hand is not allowed.',
  '',
  '- Run `speclevel check` before handing work back; every finding prints as `file:line CODE message`.',
  '- A task whose title begins with `[M]` is manual: no agent may claim, complete or release it.',
]);

export const MISSING_COMMAND_LINE =
  '- The `speclevel` command is not installed: run `npm i -g speclevel` before the first verb.';

/** The convention row of an id, or null when the id names no convention. */
export function byId(id) {
  const row = BY_ID.get(id);
  return row === undefined ? null : row;
}

// The parent directory of a skills directory: `.opencode/skills` -> `.opencode`. That parent is the
// directory a convention's kit is installed into, and it is what the detection tests first, because
// an agent directory may be empty and still be the user's choice.
export function kitDirectory(row) {
  const cut = row.skillsDir.lastIndexOf('/');
  return cut === -1 ? row.skillsDir : row.skillsDir.slice(0, cut);
}

/**
 * The conventions to install.
 *
 * `requested` is `auto`, `all`, `none` or one convention id. `auto` installs every convention the
 * detection names, in the order it named them, or the opencode convention when it names none;
 * `all` returns every row; `none` returns an empty list; an explicit id returns that one row. An
 * unknown id is a usage error, because a typo must not silently install nothing.
 */
export function resolveConventions({ requested = 'auto', detected = [] } = {}) {
  if (requested === 'none') {
    return [];
  }
  if (requested === 'all') {
    return AGENTS.slice();
  }
  if (requested === 'auto') {
    const rows = conventionsOf((Array.isArray(detected) ? detected : []).map((entry) => entry.id));
    if (rows.length > 0) {
      return rows;
    }
    return [byId('opencode')];
  }

  const row = byId(requested);
  if (row === null) {
    throw new CliError('E_USAGE', `unknown agent convention '${requested}'`);
  }
  return [row];
}

// The conventions a config's `agents` list names, in its order; an id this release does not know is
// dropped rather than guessed at, so a config written by a newer release installs what it can.
export function conventionsOf(ids) {
  const rows = [];
  for (const id of Array.isArray(ids) ? ids : []) {
    const row = byId(id);
    if (row !== null && !rows.includes(row)) {
      rows.push(row);
    }
  }
  return rows;
}

/**
 * The instruction text of a convention's managed block; identical apart from the skill path.
 *
 * `commandMissing` adds the install line, because that line is a fact about the machine and the
 * block is rewritten on every run, so it appears and disappears with the fact.
 */
export function managedBlock(conventionId, { commandMissing = false } = {}) {
  const row = byId(conventionId);
  if (row === null) {
    throw new CliError('E_USAGE', `unknown agent convention '${conventionId}'`);
  }
  const skill = `${row.skillsDir}/speclevel/SKILL.md`;
  const lines = MANAGED_BLOCK_LINES.map((line) => line.replaceAll('{skill}', skill));
  if (commandMissing === true) {
    lines.push(MISSING_COMMAND_LINE);
  }
  return lines.join('\n');
}

// A block argument is instruction text, not markers: trailing newlines are dropped so the rendered
// block always ends at the closing marker, and CRLF is normalised before the caller's line ending is
// reapplied.
function blockBody(block) {
  const text = block === null || block === undefined ? '' : String(block);
  return text.replace(/\r\n/g, '\n').replace(/^\n+/, '').replace(/\n+$/, '');
}

// The block a text carries: the earliest pair it holds, this tool's or the base release's, so a file
// with both ends with one block however they are ordered.
function locateBlock(text) {
  const candidates = [];
  const start = text.indexOf(MANAGED_START);
  const end = start === -1 ? -1 : text.indexOf(MANAGED_END, start + MANAGED_START.length);
  if (start !== -1 && end !== -1) {
    candidates.push({ start, end: end + MANAGED_END.length });
  }
  const legacyStart = text.indexOf(LEGACY_START);
  const legacyEnd =
    legacyStart === -1 ? -1 : text.indexOf(LEGACY_END, legacyStart + LEGACY_START.length);
  if (legacyStart !== -1 && legacyEnd !== -1) {
    candidates.push({ start: legacyStart, end: legacyEnd + LEGACY_END.length });
  }
  if (candidates.length === 0) {
    return null;
  }
  return candidates.reduce((first, candidate) => (candidate.start < first.start ? candidate : first));
}

// Complete blocks after the one that was just replaced are dropped, whichever pair they carry: the
// text carries exactly one managed block, and no byte outside a block is touched.
function dropExtraBlocks(text) {
  let rest = text;
  for (;;) {
    const block = locateBlock(rest);
    if (block === null) {
      return rest;
    }
    let cut = block.end;
    if (rest[cut] === '\r') {
      cut += 1;
    }
    if (rest[cut] === '\n') {
      cut += 1;
    }
    rest = rest.slice(0, block.start) + rest.slice(cut);
  }
}

/**
 * `text` with exactly one managed block.
 *
 * An existing block is replaced in place, between its markers — the base release's pair included,
 * whose markers are rewritten to this pair — so every byte outside it is preserved; a text without
 * a block receives one, separated by a blank line. The markers always stand on their own lines, and
 * the same block applied twice leaves the text unchanged.
 */
export function upsertManagedBlock(text, block) {
  const source = typeof text === 'string' ? text : '';
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = blockBody(block).split('\n');
  const rendered = [MANAGED_START, ...lines, MANAGED_END].join(eol);

  const existing = locateBlock(source);
  if (existing === null) {
    if (source === '') {
      return `${rendered}${eol}`;
    }
    const separator = source.endsWith('\n') ? eol : `${eol}${eol}`;
    return `${source}${separator}${rendered}${eol}`;
  }

  const before = source.slice(0, existing.start);
  const after = dropExtraBlocks(source.slice(existing.end));
  return `${before}${rendered}${after}`;
}
