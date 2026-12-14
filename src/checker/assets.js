// The installed surface: the files an install leaves in a project, judged by their own frontmatter.
//
// A skill or an agent that declares nothing is invisible to the agent that lists it, so a file the
// conventions name and declare nothing about is a finding, not a discovery three sessions later
// (contracts/cli.md, "The installed-asset findings"; contracts/skills.md, "What a shipped asset
// declares").
//
// Pure with respect to the filesystem: every read goes through the Tree port, and the paths are the
// ones the convention rows of `src/agents/conventions.js` name — the six skills, the review agent and
// the two command files of a convention that owns a command directory. `codex` owns no command
// directory, so its row contributes no command path. A project that installed nothing holds none of
// these files and reports nothing. The gate command is judged exactly as the entry command is: a
// command carries no `name`, and its `description` is the field that makes it visible in the palette.

import { AGENTS } from '../agents/conventions.js';
import { CliError } from '../exit.js';
import { makeFinding } from '../findings.js';
import { parseFrontmatter } from '../frontmatter.js';
import { chatCommandFile, chatCommandRows } from '../verbs.js';

// The seven skills of the installed layout, the entry first (`contracts/skills.md`, "## Outputs").
export const INSTALLED_SKILLS = Object.freeze([
  'speclevel',
  'speclevel-format',
  'speclevel-author',
  'speclevel-light',
  'speclevel-grill',
  'speclevel-execute',
  'speclevel-review',
]);

export const REVIEW_AGENT = 'speclevel-review.md';
export const COMMAND_FILE = 'speclevel.md';
export const GATE_COMMAND_FILE = 'speclevel-review.md';

const SKILL = 'skill';
const AGENT = 'agent';
const COMMAND = 'command';

// Every installed file with the checks its kind requires, in path order. A command carries no `name`
// (its name is the file's stem), so only a skill or an agent is judged for one.
export function installedAssets() {
  const rows = [];
  for (const convention of AGENTS) {
    for (const name of INSTALLED_SKILLS) {
      rows.push({ path: `${convention.skillsDir}/${name}/SKILL.md`, kind: SKILL });
    }
    rows.push({ path: `${convention.agentsDir}/${REVIEW_AGENT}`, kind: AGENT });
    if (convention.commandsDir !== null) {
      rows.push({ path: `${convention.commandsDir}/${COMMAND_FILE}`, kind: COMMAND });
      rows.push({ path: `${convention.commandsDir}/${GATE_COMMAND_FILE}`, kind: COMMAND });
      for (const verb of chatCommandRows()) {
        rows.push({ path: `${convention.commandsDir}/${chatCommandFile(verb)}`, kind: COMMAND });
      }
    }
  }
  return rows.sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0));
}

export const ASSET_KINDS = Object.freeze([SKILL, AGENT, COMMAND]);

function isSet(fields, key) {
  const value = Object.hasOwn(fields, key) ? fields[key] : undefined;
  return typeof value === 'string' && value.trim() !== '';
}

// The text of one installed file, or null when the project does not carry it. An absent file is not
// installed; any other read failure is `E_IO`, because a file the tool cannot read is never judged as
// a finding of its own.
function readInstalled(tree, target) {
  try {
    return tree.read(target);
  } catch (error) {
    if (error !== null && error !== undefined && error.message === 'E_NOT_FILE') {
      return null;
    }
    const reason = error instanceof Error ? error.message : String(error);
    throw new CliError('E_IO', `cannot read ${target}: ${reason}`);
  }
}

/**
 * The findings of the installed surface.
 *
 * `tree` is the Tree port rooted at the project. A missing file is a project that did not install it
 * and yields nothing; a file without a closed frontmatter block is `ASSET_NO_FRONTMATTER` at line 1,
 * and an installed skill or agent without a non-empty `name`, or one of the three kinds without a
 * non-empty `description`, is its own code. One defect per file: a file with no block is not judged
 * for the fields the block would carry.
 */
export function checkAssets({ tree } = {}) {
  if (tree === null || tree === undefined || typeof tree.read !== 'function') {
    return [];
  }

  const findings = [];
  for (const asset of installedAssets()) {
    const text = readInstalled(tree, asset.path);
    if (text === null) {
      continue;
    }

    const parsed = parseFrontmatter(typeof text === 'string' ? text : '');
    if (!parsed.ok) {
      findings.push(
        makeFinding(
          'ASSET_NO_FRONTMATTER',
          asset.path,
          1,
          `${asset.path} does not start with a closed frontmatter block`,
        ),
      );
      continue;
    }

    if (asset.kind !== COMMAND && !isSet(parsed.fields, 'name')) {
      findings.push(
        makeFinding(
          'ASSET_NO_NAME',
          asset.path,
          null,
          `${asset.kind} ${asset.path} carries no non-empty "name" in its frontmatter`,
        ),
      );
    }
    if (!isSet(parsed.fields, 'description')) {
      findings.push(
        makeFinding(
          'ASSET_NO_DESCRIPTION',
          asset.path,
          null,
          `${asset.kind} ${asset.path} carries no non-empty "description" in its frontmatter`,
        ),
      );
    }
  }

  findings.sort(compareFindings);
  return findings;
}

function compareFindings(a, b) {
  if (a.file !== b.file) {
    return a.file < b.file ? -1 : 1;
  }
  const left = a.line === undefined ? null : a.line;
  const right = b.line === undefined ? null : b.line;
  if (left !== right) {
    if (left === null) return -1;
    if (right === null) return 1;
    return left - right;
  }
  return a.code < b.code ? -1 : a.code > b.code ? 1 : 0;
}
