// Amendment and deviation model: the two change artifacts of a specification.
//
// An amendment lives at `amendments/NNN-<slug>.md`: the frontmatter carries
// `status`, `revision`, `affects` and `evidence`, the body carries the fragments
// it rewrites and, when it declares work, the new tasks. A deviation is one
// entry of `deviations.md`: a local implementation choice that changes no
// observable behaviour, and therefore gates nothing.
//
// The module parses both, hands out the scaffold of each of the three lanes and
// turns a parsed amendment into the findings a checker emits. It owns no policy
// about *when* an amendment may be applied: that belongs to the command.
//
// Everything here is pure except `scaffold`, which reads and writes the
// specification directory through the disk helpers. Nothing spawns a process and
// nothing prints.

import { existsSync } from 'node:fs';
import path from 'node:path';

import { PLACEHOLDER_MARKERS } from './checker/intent.js';
import { CliError } from './exit.js';
import { makeFinding } from './findings.js';
import { parseFrontmatter } from './frontmatter.js';
import { readText, writeAtomic } from './fs-utils.js';
import { parseTasks } from './markers.js';

export const AMENDMENT_DIR = 'amendments';
export const DEVIATIONS_FILE = 'deviations.md';

// The contract's three lanes, exactly as `raise --kind` names them. They map
// onto the scaffolds as follows: `deviation` appends one entry to
// `deviations.md`; `amendment` writes `amendments/NNN-<slug>.md` (plus the
// optional `## New tasks` section); `scope-change` creates a whole
// specification from the templates, which the `raise` command owns, so this
// module names the lane and refuses to write it.
export const LANES = Object.freeze(['deviation', 'amendment', 'scope-change']);
export const AMENDMENT_STATUSES = Object.freeze(['draft', 'approved', 'applied', 'rejected']);

// The `NNN-<slug>` stem: three digits, then a lowercase hyphenated slug.
const AMENDMENT_ID = /^\d{3}-[a-z0-9-]+$/;

const H2 = /^##(?:\s|$)/;
const H3 = /^###\s+/;
const FRAGMENTS_HEADING = /^##\s+Fragments\s*$/;
const NEW_TASKS_HEADING = /^##\s+New tasks\s*$/;

// `## D<N> — <date>`; the dash is written as an escape so the source stays
// ASCII.
const DEVIATION_HEADING = /^##\s+D(\d+)\s+\u2014\s+\S.*$/;

// A fenced block: three or more backticks or tildes, at most three leading
// spaces, the same shape the task parser accepts.
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

// A deviation field line: `- task: 12`, `status: open`, and the like.
const DEVIATION_FIELD = /^\s*[-*]\s*(task|status|evidence|change|why)\s*:\s*(.*)$/;

// A contract id is `contracts/<file>.md`, optionally anchored; a requirement
// id is `Requirement <N>` or a criterion number such as `38.4`.
const CONTRACT_ID = /\bcontracts\/[^\s`)]+\.md(?:#[^\s`)]+)?/;
// A whole `affects` entry: a task number, or one contract id and nothing else.
const AFFECT_CONTRACT = /^contracts\/[^\s`)]+\.md(?:#[^\s`)]+)?$/;
const REQUIREMENT_ID = /\b(?:Requirement\s+\d+|\d+\.\d+[a-z]?)\b/;

const TASK_NUMBER = /^\d+$/;

// A placeholder is a whole word bounded by whitespace, punctuation or a path
// separator, so `todo-cli` stays a name; `???` has no word shape and is matched
// as a substring.
const WORD_CHAR = '[\\p{L}\\p{N}_-]';

const PLACEHOLDER_PATTERNS = PLACEHOLDER_MARKERS.map((marker) => ({
  marker,
  pattern: marker === '???'
    ? null
    : new RegExp(`(?<!${WORD_CHAR})${escapeRegExp(marker)}(?!${WORD_CHAR})`, 'iu'),
}));

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function asText(value) {
  return value === null || value === undefined ? '' : String(value);
}

function stripCr(line) {
  return line.endsWith('\r') ? line.slice(0, -1) : line;
}

function hasPlaceholder(value) {
  const text = asText(value);
  if (text === '') {
    return false;
  }
  for (const entry of PLACEHOLDER_PATTERNS) {
    const found = entry.pattern === null ? text.includes(entry.marker) : entry.pattern.test(text);
    if (found) {
      return true;
    }
  }
  return false;
}

/** The path of one amendment: `<specDir>/amendments/<id>.md`. */
export function amendmentPath(specDir, id) {
  return path.join(asText(specDir), AMENDMENT_DIR, `${asText(id)}.md`);
}

// The index of the closing `---` line, or 0 when the text carries no leading
// block. The values themselves come from `parseFrontmatter`; this scan only
// locates a field's line for a finding.
function frontmatterLimit(lines) {
  if (lines.length < 2 || stripCr(lines[0]) !== '---') {
    return 0;
  }
  for (let index = 1; index < lines.length; index += 1) {
    if (stripCr(lines[index]) === '---') {
      return index;
    }
  }
  return 0;
}

// The 1-based line of a frontmatter key, or null when the key is absent.
function fieldLine(lines, limit, key) {
  for (let index = 0; index < limit; index += 1) {
    const line = stripCr(lines[index]);
    const colon = line.indexOf(':');
    if (colon !== -1 && line.slice(0, colon).trim() === key) {
      return index + 1;
    }
  }
  return null;
}

// The index of the first body line: after the closing `---` line, or 0.
function bodyStartIndex(lines) {
  const limit = frontmatterLimit(lines);
  return limit === 0 ? 0 : limit + 1;
}

// Locate a level-two section by its exact heading, skipping fences. Returns
// `{ lines, firstLine }` for the body, or null when the heading is absent.
function findSection(lines, from, heading) {
  let fence = null;
  let start = -1;

  for (let index = from; index < lines.length; index += 1) {
    const line = stripCr(lines[index]);
    const match = FENCE.exec(line);

    if (fence !== null) {
      if (match !== null && match[1][0] === fence.char && match[1].length >= fence.length) {
        fence = null;
      }
      continue;
    }
    if (match !== null) {
      fence = { char: match[1][0], length: match[1].length };
      continue;
    }
    if (start === -1) {
      if (heading.test(line)) {
        start = index;
      }
      continue;
    }
    if (H2.test(line)) {
      return { lines: lines.slice(start + 1, index), firstLine: start + 2 };
    }
  }

  if (start === -1) {
    return null;
  }
  return { lines: lines.slice(start + 1), firstLine: start + 2 };
}

// Every fenced block of a section body, in order: `{ text, line }`, the text
// joined without the fence lines and `line` the 1-based line of the opening.
// An unclosed fence keeps the lines it holds, so a half-typed block is still
// readable instead of silently vanishing.
function fencedBlocks(lines, firstLine) {
  const blocks = [];
  let open = null;

  for (let index = 0; index < lines.length; index += 1) {
    const line = stripCr(lines[index]);
    const match = FENCE.exec(line);
    if (open === null) {
      if (match !== null) {
        open = { char: match[1][0], length: match[1].length, at: index, content: [] };
      }
      continue;
    }
    if (match !== null && match[1][0] === open.char && match[1].length >= open.length) {
      blocks.push({ text: open.content.join('\n'), line: firstLine + open.at });
      open = null;
      continue;
    }
    open.content.push(line);
  }

  if (open !== null) {
    blocks.push({ text: open.content.join('\n'), line: firstLine + open.at });
  }
  return blocks;
}

// Every `### ` heading of a section body that sits outside a fence, with its
// 1-based line: `{ text, line }`. A fragment subsection names the file whose
// text changes, so a placeholder there is as undecided as one in a fence.
function subsectionHeadings(section) {
  const headings = [];
  let fence = null;

  for (let index = 0; index < section.lines.length; index += 1) {
    const line = stripCr(section.lines[index]);
    const match = FENCE.exec(line);
    if (fence !== null) {
      if (match !== null && match[1][0] === fence.char && match[1].length >= fence.length) {
        fence = null;
      }
      continue;
    }
    if (match !== null) {
      fence = { char: match[1][0], length: match[1].length };
      continue;
    }
    if (H3.test(line)) {
      headings.push({ text: line, line: section.firstLine + index });
    }
  }
  return headings;
}

// The `## New tasks` section: the task numbers it declares plus the body text a
// placeholder marker can sit in. The section is a sequence of fenced blocks, and
// a hand-written section holds the task lines directly, so both shapes are read
// with the task grammar instead of a second parser. Writing the task graph is
// task 43's job; this module only parses what the amendment declares.
function newTasksSection(lines, from) {
  const section = findSection(lines, from, NEW_TASKS_HEADING);
  if (section === null) {
    return null;
  }
  const blocks = fencedBlocks(section.lines, section.firstLine);
  if (blocks.length > 0) {
    const body = blocks.map((block) => block.text).join('\n');
    return { tasks: parseTasks(body).order, body, line: blocks[0].line };
  }
  // A hand-written section has no fence: point the finding at the first body
  // line that carries a marker, so it lands where the author must write.
  const body = section.lines.join('\n');
  const at = section.lines.findIndex((line) => hasPlaceholder(stripCr(line)));
  return {
    tasks: parseTasks(body).order,
    body,
    line: at === -1 ? section.firstLine : section.firstLine + at,
  };
}

// A known task set from the caller: an array or a Set of numbers, or null when
// the caller cannot say which tasks exist.
function knownTaskSet(value) {
  if (value instanceof Set) {
    return new Set([...value].map(String));
  }
  if (Array.isArray(value)) {
    return new Set(value.map(String));
  }
  return null;
}

function integerOption(value) {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const number = Number(value);
  return Number.isInteger(number) ? number : null;
}

/**
 * Parse one `amendments/NNN-<slug>.md` text.
 *
 * `file` supplies the `id` and `slug` (the `NNN-<slug>` stem of its basename).
 * `options.revision` is the specification's current revision and
 * `options.tasks` the task numbers `tasks.md` defines; without them the two
 * checks that need a reference are skipped, because an identifier cannot be
 * judged against nothing.
 *
 * `ok` is false while an error stands or while an author-decided field still
 * carries a placeholder marker, so a fresh scaffold is red until somebody fills
 * it. Every error names the line of the offending field.
 */
export function parseAmendment(text, file, options = {}) {
  const settings = options !== null && typeof options === 'object' ? options : {};
  const source = asText(text);
  const lines = source.split(/\r?\n/);
  const filePath = asText(file);

  const base = path.basename(filePath).replace(/\.md$/i, '');
  const id = base;
  const slug = base.replace(/^\d{3}-/, '');
  const limit = frontmatterLimit(lines);
  const lineOf = (key) => (limit === 0 ? null : fieldLine(lines, limit, key));

  const fields = parseFrontmatter(source).fields;
  const status = asText(fields.status).trim();
  const rawRevision = asText(fields.revision).trim();
  const revision = TASK_NUMBER.test(rawRevision) ? Number(rawRevision) : null;
  const affects = asText(fields.affects)
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
  const evidence = asText(fields.evidence).trim();

  const from = bodyStartIndex(lines);
  const fragmentsSection = findSection(lines, from, FRAGMENTS_HEADING);
  const fragmentBlocks = fragmentsSection === null
    ? []
    : fencedBlocks(fragmentsSection.lines, fragmentsSection.firstLine);
  const fragments = [];
  for (let index = 0; index < fragmentBlocks.length; index += 2) {
    fragments.push({
      before: fragmentBlocks[index].text,
      after: index + 1 < fragmentBlocks.length ? fragmentBlocks[index + 1].text : null,
    });
  }
  const headings = fragmentsSection === null ? [] : subsectionHeadings(fragmentsSection);

  const newTasks = newTasksSection(lines, from);

  const errors = [];
  const push = (code, line, message) => {
    errors.push({ code, line, message });
  };

  if (!AMENDMENT_ID.test(id)) {
    push('AMENDMENT_BAD_ID', 1, `the file name "${base}" is not a "NNN-<slug>" amendment id`);
  }

  if (status === '' || !AMENDMENT_STATUSES.includes(status)) {
    push(
      'AMENDMENT_BAD_STATUS',
      lineOf('status'),
      `the status "${status}" is not one of ${AMENDMENT_STATUSES.join(', ')}`,
    );
  }

  // A record is checked for currency only while it is still going to be applied:
  // `applied` and `rejected` name a transition that already happened or never
  // will, so neither can hold the revision the specification has since reached.
  // The status decides what the number means and never whether the field holds
  // one, which is why the not-an-integer limb above is status-blind.
  const currentRevision = integerOption(settings.revision);
  const closed = status === 'applied' || status === 'rejected';
  if (revision === null) {
    push('AMENDMENT_UNKNOWN_REVISION', lineOf('revision'), 'the revision is not an integer');
  } else if (!closed && currentRevision !== null && revision !== currentRevision) {
    push(
      'AMENDMENT_UNKNOWN_REVISION',
      lineOf('revision'),
      `the revision ${revision} is not the specification's current revision ${currentRevision}`,
    );
  }

  if (affects.length === 0) {
    push('AMENDMENT_NO_AFFECTS', lineOf('affects'), 'affects names no task and no contract id');
  } else if (!affects.some((entry) => TASK_NUMBER.test(entry) || AFFECT_CONTRACT.test(entry))) {
    // A value that is neither a task number nor a contract id decides nothing,
    // so it is the same defect as an empty list instead of a silent pass.
    push(
      'AMENDMENT_NO_AFFECTS',
      lineOf('affects'),
      `affects names no task and no contract id: ${affects.join(', ')}`,
    );
  } else {
    const tasks = knownTaskSet(settings.tasks);
    if (tasks !== null) {
      for (const entry of affects) {
        if (TASK_NUMBER.test(entry) && !tasks.has(entry)) {
          push(
            'AMENDMENT_UNKNOWN_TASK',
            lineOf('affects'),
            `affects names task ${entry}, which tasks.md does not define`,
          );
        }
      }
    }
  }

  if (evidence === '') {
    push('AMENDMENT_NO_EVIDENCE', lineOf('evidence'), 'the amendment carries no evidence');
  }

  // A field still carrying a placeholder marker is an author decision nobody has
  // made yet. It is a malformed block, not silence: `check` must stay red on a
  // file whose fields still say the marker, which is what the lane promises.
  const placeholder = (name, line, value) => {
    if (hasPlaceholder(value)) {
      push('BLOCK_MALFORMED', line, `the "${name}" field still carries a placeholder marker`);
    }
  };

  placeholder('status', lineOf('status'), status);
  placeholder('revision', lineOf('revision'), rawRevision);
  placeholder('affects', lineOf('affects'), asText(fields.affects));
  placeholder('evidence', lineOf('evidence'), evidence);
  for (const heading of headings) {
    placeholder('fragment heading', heading.line, heading.text);
  }
  for (const block of fragmentBlocks) {
    placeholder('fragment body', block.line, block.text);
  }
  if (newTasks !== null) {
    placeholder('new tasks body', newTasks.line, newTasks.body);
  }

  return {
    ok: errors.length === 0,
    id,
    slug,
    status: status === '' ? null : status,
    revision,
    affects,
    evidence,
    fragments,
    newTasks: newTasks === null ? [] : newTasks.tasks,
    errors,
    file: filePath,
  };
}

// One parsed deviation: the heading line, the fields it carries, and the lane
// violation when it names something an amendment owns.
function toDeviation(entry) {
  const contractMention = [];
  const requirementMention = [];
  for (const { number, text } of entry.body) {
    const contract = CONTRACT_ID.exec(text);
    if (contract !== null) {
      contractMention.push({ value: contract[0], line: number });
    }
    const requirement = REQUIREMENT_ID.exec(text);
    if (requirement !== null) {
      requirementMention.push({ value: requirement[0], line: number });
    }
  }

  const errors = [];
  const first = contractMention[0] ?? requirementMention[0] ?? null;
  if (first !== null) {
    const what = contractMention.length > 0
      ? `contract ${contractMention[0].value}`
      : `requirement ${requirementMention[0].value}`;
    errors.push({
      code: 'DEVIATION_OUT_OF_LANE',
      line: first.line,
      message: `the deviation names ${what}, so the change belongs to the amendment lane`,
    });
  }

  return {
    id: entry.id,
    contract: contractMention.length > 0 ? contractMention[0].value : null,
    requirement: requirementMention.length > 0 ? requirementMention[0].value : null,
    reason: entry.fields.why === undefined ? null : entry.fields.why,
    line: entry.line,
    errors,
  };
}

/**
 * Parse one `deviations.md` text into its entries.
 *
 * Each entry is a `## D<N> — <date>` heading with the five field lines; the
 * result is `{ id, contract, requirement, reason, line, errors }`, where
 * `contract` and `requirement` are the first mention of each and `reason` is
 * the `why` field. A mention of a contract path or a requirement id is
 * `DEVIATION_OUT_OF_LANE` at the line it sits on, because that change belonged
 * to the amendment lane.
 */
export function parseDeviations(text, file) {
  const lines = asText(text).split(/\r?\n/);
  const entries = [];
  let current = null;
  let fence = null;

  const close = () => {
    if (current !== null) {
      entries.push(toDeviation(current));
      current = null;
    }
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = stripCr(lines[index]);
    const match = FENCE.exec(line);

    if (fence !== null) {
      if (match !== null && match[1][0] === fence.char && match[1].length >= fence.length) {
        fence = null;
      }
      if (current !== null) {
        current.body.push({ number: index + 1, text: line });
      }
      continue;
    }
    if (match !== null) {
      fence = { char: match[1][0], length: match[1].length };
      if (current !== null) {
        current.body.push({ number: index + 1, text: line });
      }
      continue;
    }

    const heading = DEVIATION_HEADING.exec(line);
    if (heading !== null) {
      close();
      current = { id: heading[1], line: index + 1, body: [], fields: {} };
      continue;
    }
    if (H2.test(line)) {
      close();
      continue;
    }
    if (current !== null) {
      current.body.push({ number: index + 1, text: line });
      const field = DEVIATION_FIELD.exec(line);
      if (field !== null && current.fields[field[1]] === undefined) {
        current.fields[field[1]] = field[2].trim();
      }
    }
  }

  close();
  return entries;
}

/**
 * The findings a parsed amendment yields, in the catalogue's severities.
 *
 * `validateShape` only restates what `parseAmendment` already saw; it decides
 * nothing on its own, so the checker and the command cannot disagree about a
 * file.
 */
export function validateShape(parsed) {
  if (parsed === null || typeof parsed !== 'object' || !Array.isArray(parsed.errors)) {
    return [];
  }
  const file = typeof parsed.file === 'string' && parsed.file !== '' ? parsed.file : AMENDMENT_DIR;
  return parsed.errors.map((error) => makeFinding(error.code, file, error.line ?? null, error.message));
}

// The marker a scaffold writes where the author must decide. The first entry of
// the shared list is the one every other artifact uses for the same purpose.
const PLACEHOLDER = PLACEHOLDER_MARKERS[0];
const FENCE_LINE = '```';

function titleFromSlug(slug) {
  return asText(slug).split('-').filter((word) => word !== '').join(' ');
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

// The frontmatter text of one field: the caller's value verbatim (a list joined
// with ", "), or the marker when the field was not given.
function fieldText(fields, key) {
  if (!hasOwn(fields, key) || fields[key] === undefined) {
    return PLACEHOLDER;
  }
  const value = fields[key];
  return Array.isArray(value) ? value.map(asText).join(', ') : asText(value);
}

// The body markers a bare scaffold writes: a fragment subsection over its
// before/after fences, and, when the change adds work, the new-tasks block.
function placeholderBody(withTasks) {
  const lines = [
    `### \`${PLACEHOLDER}\``,
    '',
    FENCE_LINE,
    PLACEHOLDER,
    FENCE_LINE,
    '',
    FENCE_LINE,
    PLACEHOLDER,
    FENCE_LINE,
  ];
  if (withTasks) {
    lines.push('', '## New tasks', '', FENCE_LINE, PLACEHOLDER, FENCE_LINE);
  }
  return lines;
}

function amendmentSkeleton({ id, slug, withTasks, fields }) {
  const status = hasOwn(fields, 'status') && fields.status !== undefined
    ? asText(fields.status)
    : 'draft';
  const lines = [
    '---',
    `status: ${status}`,
    `revision: ${fieldText(fields, 'revision')}`,
    `affects: ${fieldText(fields, 'affects')}`,
    `evidence: ${fieldText(fields, 'evidence')}`,
    '---',
    '',
    `# Amendment ${asText(id)}: ${titleFromSlug(slug)}`,
    '',
    '## Fragments',
    '',
  ];
  // A marker belongs only to a field the caller did not supply. A scaffold that
  // was given no field at all also marks the body; one that was given fields
  // leaves the sections empty, so a fully specified amendment parses green.
  if (Object.keys(fields).length === 0) {
    lines.push(...placeholderBody(withTasks));
  } else if (withTasks) {
    lines.push('', '## New tasks', '');
  }
  return `${lines.join('\n')}\n`;
}

function deviationSkeleton({ id, fields }) {
  const value = (key, fallback) => (
    hasOwn(fields, key) && fields[key] !== undefined ? asText(fields[key]) : fallback
  );
  const lines = [
    `## D${asText(id)} \u2014 ${new Date().toISOString().slice(0, 10)}`,
    '',
    `- task: ${value('task', PLACEHOLDER)}`,
    `- status: ${value('status', 'open')}`,
    `- evidence: ${value('evidence', PLACEHOLDER)}`,
    `- change: ${value('change', PLACEHOLDER)}`,
    `- why: ${value('why', PLACEHOLDER)}`,
  ];
  return `${lines.join('\n')}\n`;
}

/**
 * Write the artifact of one change lane into `specDir`.
 *
 * The contract's lanes map onto the scaffolds as follows:
 *
 * - `deviation` appends a `## D<N> — <date>` entry to `deviations.md`, creating
 *   the file when the specification has no deviation yet;
 * - `amendment` writes a new `amendments/NNN-<slug>.md`, a change that rewrites
 *   existing text, plus a `## New tasks` section when `withTasks` is set;
 * - `scope-change` creates a whole specification from the templates, which the
 *   `raise` command owns (task 38), so this module names the lane and refuses
 *   to write it.
 *
 * `fields` carries the values the caller already decided - `status`, `revision`,
 * `affects` and `evidence` for an amendment, `task`, `status`, `evidence`,
 * `change` and `why` for a deviation. A given value is written verbatim (a list
 * is joined with ", "); a field the caller did not give is written as a
 * placeholder marker, so the artifact stays red under `check` until an author
 * fills it. A new amendment is never written over an existing file.
 */
export function scaffold(specDir, { lane, id, slug, fields = {}, withTasks = false } = {}) {
  if (!LANES.includes(lane)) {
    throw new CliError('E_USAGE', `unknown lane "${asText(lane)}"; expected one of ${LANES.join(', ')}`);
  }
  const spec = asText(specDir);
  const number = asText(id);
  const values = fields !== null && typeof fields === 'object' && !Array.isArray(fields) ? fields : {};

  if (lane === 'scope-change') {
    throw new CliError(
      'E_USAGE',
      'the scope-change lane creates a new specification from the templates; it is the raise command\'s artifact, not a single-file scaffold',
    );
  }

  if (lane === 'deviation') {
    const target = path.join(spec, DEVIATIONS_FILE);
    const entry = deviationSkeleton({ id: number.replace(/^[Dd]/, ''), fields: values });
    const previous = existsSync(target) ? readText(target) : '';
    const text = previous.trim() === ''
      ? entry
      : `${previous.replace(/\s*$/, '')}\n\n${entry}`;
    writeAtomic(target, text);
    return { path: target, files: [target] };
  }

  const stem = asText(slug) === '' ? number : `${number}-${asText(slug)}`;
  const target = amendmentPath(spec, stem);
  if (existsSync(target)) {
    throw new CliError('E_SPEC_EXISTS', `${target} already exists`);
  }
  writeAtomic(target, amendmentSkeleton({ id: number, slug, withTasks, fields: values }));
  return { path: target, files: [target] };
}
