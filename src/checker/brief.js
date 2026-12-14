// `brief.md` checker: the light lane's description artifact.
//
// The brief is the description and `tasks.md` is the work; this module judges the brief's own
// grammar, its state line against the plan, and its question log (grill.md or the no-questions
// line).
//
// Pure by contract: text in, a model and its findings out. It reads no
// filesystem, touches no process or console, and never throws on a malformed
// file, because the text it judges is a person's work in progress. The
// frontmatter block is read by `parseFrontmatter` and the `State:` line by
// `parseStateLine`; neither grammar is re-implemented here.

import { makeFinding } from '../findings.js';
import { parseFrontmatter } from '../frontmatter.js';
import { laneTable, matchesWord } from '../lanes.js';
import { BRIEF_STATES, parseStateLine } from '../markers.js';
import { checkBoundaries, checkCriterionCodes, contractInfo } from './boundaries.js';
import { checkEdgeMatrix } from './edge-matrix.js';

const TITLE = /^#[ \t]+Brief:[ \t]*(.*)$/;
const SECTION = /^##[ \t]+(.+?)[ \t]*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const ACCEPTANCE_ITEM = /^ {0,3}(\d+)\.\s+(\S.*)$/;
// The proof a light acceptance item may name: a check (`(check: ...)`) or an observable
// (`(observable: <text>)`), the two forms the heavy lane also accepts. Both satisfy the proof rule;
// a light brief never resolves a path, so the captured text carries whichever form was written.
const CHECK_REFERENCE = /\(\s*(?:check|observable):\s*([^)]*)\)/;
const DIAGNOSIS_LINE = /^\s*(?:-\s*)?(Command|Exit|Observed):[ \t]*(.*)$/;
const REQUIRED_SECTIONS = Object.freeze(['Behaviour', 'Acceptance', 'Out of Scope', 'Verification']);
const LIFECYCLE_FIELDS = Object.freeze([
  'status',
  'branch',
  'started',
  'shipped',
  'updated',
  'verdict',
  'reviewed',
  'blockers',
]);
const TYPES = Object.freeze(['change', 'bug']);

// The lifecycle statuses each written state agrees with (contracts/brief.md, "The state line").
// The light lane's one writer (`src/markers.js` `rewriteLifecycle`) keeps the frontmatter `status`
// and the `State:` line in step, so a correct lifecycle rests in these pairs: `open` before the
// first claim — through draft, grilled and approved, and in-progress while the plan has no claim
// yet — `claimed` only while a task is in flight, and `done` once the status has reached done or
// shipped. `archived` and `superseded` are terminal and keep whatever state the brief carried.
const STATE_STATUSES = Object.freeze({
  open: Object.freeze(['draft', 'grilled', 'approved', 'in-progress']),
  claimed: Object.freeze(['in-progress']),
  done: Object.freeze(['done', 'shipped']),
});
const TERMINAL_STATUSES = Object.freeze(['archived', 'superseded']);

function statusChoices(statuses) {
  return statuses.length === 1
    ? statuses[0]
    : `${statuses.slice(0, -1).join(', ')} or ${statuses[statuses.length - 1]}`;
}

// The no-questions line of a light brief (`contracts/brief.md`, "The no-questions line"). It sits
// on the line immediately after the `State:` line; the prefix is literal and case-sensitive, the
// separators are one space, U+2014 EM DASH, one space, the reason holds at least one non-space
// character and the stripped line ends with a full stop.
const QUESTIONS_LINE = /^Questions: none \u2014 \S.*\.$/;

function stripCr(line) {
  return line.endsWith('\r') ? line.slice(0, -1) : line;
}

// A value with the backticks the contract tolerates removed and the rest
// trimmed. An empty result is read as absent by the caller.
function plain(value) {
  return value.replace(/`/g, '').trim();
}

function lifecycleOf(fields) {
  const lifecycle = {};
  for (const key of LIFECYCLE_FIELDS) {
    const value = fields[key];
    lifecycle[key] = typeof value === 'string' && value !== '' ? value : null;
  }
  return lifecycle;
}

// The 1-based line of a frontmatter field, or null. This locates a line; the
// value itself still comes from `parseFrontmatter`.
function fieldLine(text, key) {
  const lines = text.split('\n');
  if (lines.length === 0 || stripCr(lines[0]) !== '---') {
    return null;
  }
  for (let index = 1; index < lines.length; index += 1) {
    const line = stripCr(lines[index]);
    if (line === '---') {
      return null;
    }
    const colon = line.indexOf(':');
    if (colon === -1) {
      continue;
    }
    if (line.slice(0, colon).trim() === key) {
      return index + 1;
    }
  }
  return null;
}

// The body lines and the 1-based number of the body's first line, so every
// finding reports the line of the whole file, not of the slice.
function splitBody(text, bodyStart) {
  const startLine = text.slice(0, bodyStart).split('\n').length;
  const lines = text.slice(bodyStart).split('\n').map(stripCr);
  return { lines, startLine };
}

// One pass over the body: the opening title, the state line, and the `##`
// sections with their content lines. A fenced block is opaque, so a heading, a
// `State:` line or an acceptance item inside one is not read.
function scanBody(lines, startLine) {
  const sections = new Map();
  let current = null;
  let fence = null;
  let title = null;
  let state = null;
  let owner = null;
  let stateLine = null;
  let opening = true;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const lineNumber = startLine + index;
    const fenceMatch = FENCE.exec(line);

    if (fence !== null) {
      if (fenceMatch !== null && fenceMatch[1][0] === fence.char && fenceMatch[1].length >= fence.length) {
        fence = null;
      }
      if (current !== null) {
        current.lines.push({ line: lineNumber, text: line });
      }
      continue;
    }

    if (fenceMatch !== null) {
      fence = { char: fenceMatch[1][0], length: fenceMatch[1].length };
      if (current !== null) {
        current.lines.push({ line: lineNumber, text: line });
      }
      continue;
    }

    if (opening && line.trim() !== '') {
      opening = false;
      const match = TITLE.exec(line);
      if (match !== null && match[1].trim() !== '') {
        title = match[1].trim();
      }
    }

    const heading = SECTION.exec(line);
    if (heading !== null) {
      const name = heading[1].trim();
      if (!sections.has(name)) {
        sections.set(name, { name, line: lineNumber, lines: [] });
      }
      current = sections.get(name);
      continue;
    }

    if (current !== null) {
      current.lines.push({ line: lineNumber, text: line });
    }

    if (stateLine === null) {
      const parsed = parseStateLine(line, lineNumber);
      if (parsed !== null) {
        state = parsed.state;
        owner = parsed.owner;
        stateLine = lineNumber;
      }
    }
  }

  return { title, state, owner, stateLine, sections };
}

function sectionOf(sections, name) {
  return sections.has(name) ? sections.get(name) : null;
}

function isEmpty(section) {
  return section === null || !section.lines.some(({ text }) => text.trim() !== '');
}

function behaviourText(section) {
  return section === null ? '' : section.lines.map(({ text }) => text).join('\n').trim();
}

function boundaryLines(section) {
  if (section === null) {
    return [];
  }
  const out = [];
  for (const { text } of section.lines) {
    const value = text.trim();
    if (value === '') {
      continue;
    }
    out.push(value.replace(/^[-*]\s+/, '').trim());
  }
  return out;
}

// The commands of the verification block. A fenced block is the contract's
// carrier; a section written without one falls back to its plain lines.
function commandLines(section) {
  if (section === null) {
    return [];
  }
  const fenced = [];
  let fence = null;
  let sawFence = false;
  for (const { text } of section.lines) {
    const match = FENCE.exec(text);
    if (fence !== null) {
      if (match !== null && match[1][0] === fence.char && match[1].length >= fence.length) {
        fence = null;
        continue;
      }
      const value = text.trim();
      if (value !== '') {
        fenced.push(value);
      }
      continue;
    }
    if (match !== null) {
      sawFence = true;
      fence = { char: match[1][0], length: match[1].length };
    }
  }
  if (sawFence) {
    return fenced;
  }
  return section.lines.map(({ text }) => text.trim()).filter((value) => value !== '');
}

// The numbered acceptance items. An item starts on its numbered line and runs
// through its indented continuation lines until a blank line or the next item,
// so a check reference on the second line still belongs to the item.
function acceptanceItems(section) {
  if (section === null) {
    return [];
  }
  const items = [];
  let current = null;
  for (const { line, text } of section.lines) {
    const match = ACCEPTANCE_ITEM.exec(text);
    if (match !== null) {
      current = { id: match[1], line, parts: [match[2]] };
      items.push(current);
      continue;
    }
    if (current === null) {
      continue;
    }
    if (text.trim() === '') {
      current = null;
      continue;
    }
    current.parts.push(text.trim());
  }

  return items.map((item) => {
    const joined = item.parts.join(' ').replace(/\s+/g, ' ').trim();
    const reference = CHECK_REFERENCE.exec(joined);
    const check = reference === null ? null : plain(reference[1]) || null;
    const text = joined
      .replace(CHECK_REFERENCE, '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/\s+([.,;:])/g, '$1');
    return { id: item.id, text, check, line: item.line };
  });
}

// The diagnosis block: `- Command:`, `- Exit:` and `- Observed:`, the leading
// dash and the backticks both optional.
function parseDiagnosis(section) {
  if (section === null) {
    return { present: false, headingLine: null, command: null, exit: null, observed: null, exitLine: null, observedLine: null };
  }
  let command = null;
  let exit = null;
  let observed = null;
  let exitLine = null;
  let observedLine = null;

  for (const { line, text } of section.lines) {
    const match = DIAGNOSIS_LINE.exec(text);
    if (match === null) {
      continue;
    }
    const field = match[1];
    const value = plain(match[2]);
    if (field === 'Command' && command === null) {
      command = value === '' ? null : value;
    } else if (field === 'Exit' && exitLine === null) {
      exitLine = line;
      exit = /^-?\d+$/.test(value) ? Number(value) : null;
    } else if (field === 'Observed' && observedLine === null) {
      observedLine = line;
      observed = value;
    }
  }

  return { present: true, headingLine: section.line, command, exit, observed, exitLine, observedLine };
}

// The line immediately after the `State:` line, stripped of a trailing carriage return and trailing
// whitespace, or null when the state line is absent or is the body's last line. The form is
// positional: a blank line, a comment or the same text further down does not satisfy it.
function questionsLine(lines, startLine, stateLine) {
  if (stateLine === null || stateLine === undefined) {
    return null;
  }
  const index = stateLine - startLine + 1;
  if (index < 0 || index >= lines.length) {
    return null;
  }
  return String(lines[index]).replace(/[ \t\r]+$/, '');
}

function emptyModel(file) {
  return {
    file,
    kind: null,
    type: 'change',
    lifecycle: lifecycleOf({}),
    state: null,
    owner: null,
    title: null,
    acceptance: [],
    sections: { behaviour: '', outOfScope: [], verification: [] },
    diagnosis: null,
  };
}

/**
 * Parse one brief into its model and its findings.
 *
 * `options.file` names the file a finding reports (default `brief.md`);
 * `options.status` is the specification's lifecycle status, used only by
 * `BRIEF_STATE_MISMATCH`, and `null` (the default) means "not known yet" and
 * produces no mismatch;
 * `options.grill` says whether the specification carries `grill.md`: `true` when it does, `false`
 * when it does not, and `null` (the default) when the caller did not measure it, which judges no
 * question log at all;
 * `options.planState` is the unit state the plan's markers derive (`open`, `claimed` or `done`), or
 * `null` when no plan was measured, and a written state that disagrees with it is
 * `BRIEF_STATE_MISMATCH` at `warn`.
 * A missing or whitespace-only text is the single
 * `BRIEF_MISSING` finding; every other malformed file still yields a partial
 * model, so one run reports every defect.
 */
export function parseBrief(text, options = {}) {
  const opts = options !== null && typeof options === 'object' ? options : {};
  const file = typeof opts.file === 'string' && opts.file !== '' ? opts.file : 'brief.md';
  const source = typeof text === 'string' ? text : '';
  const findings = [];

  if (source.trim() === '') {
    findings.push(makeFinding('BRIEF_MISSING', file, null, `${file} is missing or empty`));
    return { model: emptyModel(file), findings };
  }

  const frontmatter = parseFrontmatter(source);
  const fields = frontmatter.ok ? frontmatter.fields : {};
  const { lines, startLine } = splitBody(source, frontmatter.ok ? frontmatter.bodyStart : 0);
  const scanned = scanBody(lines, startLine);
  const sections = scanned.sections;

  const typeRaw = typeof fields.type === 'string' ? fields.type.trim() : '';
  const type = typeRaw === '' ? 'change' : typeRaw;
  const status = typeof opts.status === 'string' && opts.status.trim() !== '' ? opts.status.trim() : null;
  const grill = opts.grill === true ? true : opts.grill === false ? false : null;
  const planState = typeof opts.planState === 'string' && opts.planState !== '' ? opts.planState : null;
  const questions = questionsLine(lines, startLine, scanned.stateLine);

  const acceptanceSection = sectionOf(sections, 'Acceptance');
  const acceptance = acceptanceItems(acceptanceSection);
  const diagnosis = parseDiagnosis(sectionOf(sections, 'Diagnosis'));

  // The line of an item is internal: the contract's model carries the id, the
  // text and the check alone, and a finding reports the line on its own.
  const acceptanceModel = acceptance.map(({ id, text: itemText, check }) => ({
    id,
    text: itemText,
    check,
  }));

  const model = {
    file,
    kind: typeof fields.kind === 'string' && fields.kind.trim() !== '' ? fields.kind.trim() : null,
    type,
    lifecycle: lifecycleOf(fields),
    state: scanned.state,
    owner: scanned.owner,
    title: scanned.title,
    acceptance: acceptanceModel,
    sections: {
      behaviour: behaviourText(sectionOf(sections, 'Behaviour')),
      outOfScope: boundaryLines(sectionOf(sections, 'Out of Scope')),
      verification: commandLines(sectionOf(sections, 'Verification')),
    },
    diagnosis: diagnosis.present
      ? { command: diagnosis.command, exit: diagnosis.exit, observed: diagnosis.observed }
      : null,
  };

  // The findings, in the order of the contract's error table.

  if (scanned.title === null) {
    findings.push(makeFinding('BRIEF_NO_TITLE', file, null, `${file} opens with no "# Brief: <title>" heading`));
  }

  if (scanned.stateLine === null) {
    findings.push(makeFinding('BRIEF_NO_STATE', file, null, `${file} has no "State:" line`));
  } else if (!BRIEF_STATES.includes(scanned.state)) {
    findings.push(makeFinding(
      'BRIEF_NO_STATE',
      file,
      scanned.stateLine,
      `state "${scanned.state}" is outside open, claimed and done`,
    ));
  }

  for (const name of REQUIRED_SECTIONS) {
    const section = sectionOf(sections, name);
    if (section === null) {
      findings.push(makeFinding('BRIEF_MISSING_SECTION', file, null, `missing "## ${name}" section`));
    } else if (isEmpty(section)) {
      findings.push(makeFinding('BRIEF_MISSING_SECTION', file, section.line, `empty "## ${name}" section`));
    }
  }

  if (acceptanceSection !== null && acceptance.length === 0) {
    findings.push(makeFinding(
      'BRIEF_NO_AC',
      file,
      acceptanceSection.line,
      'the acceptance section holds no numbered item',
    ));
  }

  for (const item of acceptance) {
    if (item.check === null) {
      findings.push(makeFinding(
        'BRIEF_AC_UNTESTABLE',
        file,
        item.line,
        `acceptance item ${item.id} names no proof; write (check: ...) or (observable: ...)`,
      ));
    }
  }

  if (typeRaw !== '' && !TYPES.includes(typeRaw)) {
    findings.push(makeFinding(
      'BRIEF_TYPE_UNKNOWN',
      file,
      fieldLine(source, 'type'),
      `type "${typeRaw}" is outside change and bug`,
    ));
  }

  if (status !== null && BRIEF_STATES.includes(scanned.state) && !TERMINAL_STATUSES.includes(status)) {
    const allowed = STATE_STATUSES[scanned.state];
    if (!allowed.includes(status)) {
      findings.push(makeFinding(
        'BRIEF_STATE_MISMATCH',
        file,
        scanned.stateLine,
        `state "${scanned.state}" but the specification is "${status}", not ${statusChoices(allowed)}`,
      ));
    }
  }

  // The state line is the plan's summary, and a written value that disagrees with the markers of
  // `tasks.md` is the stale line this rule exists to make visible. The lifecycle comparison above
  // owns the same code; a line that already failed it is not reported twice.
  if (
    planState !== null
    && BRIEF_STATES.includes(scanned.state)
    && scanned.state !== planState
    && !findings.some((finding) => finding.code === 'BRIEF_STATE_MISMATCH')
  ) {
    findings.push(makeFinding(
      'BRIEF_STATE_MISMATCH',
      file,
      scanned.stateLine,
      `state "${scanned.state}" but the plan's markers read "${planState}"`,
    ));
  }

  // The question log: `grill.md` or the no-questions line satisfies the rule, and only a caller
  // that measured both (a light unit's full run) can report the absence.
  if (grill === false && !QUESTIONS_LINE.test(questions ?? '')) {
    findings.push(makeFinding(
      'GRILL_MISSING',
      file,
      scanned.stateLine,
      'a light unit records its grilling as grill.md or as one line after the State: line, '
        + '"Questions: none \u2014 <reason>."',
    ));
  }

  if (type === 'bug' && (!diagnosis.present || diagnosis.command === null)) {
    findings.push(makeFinding(
      'BRIEF_DIAGNOSIS_MISSING',
      file,
      diagnosis.headingLine,
      'a bug brief records no failing command in its "## Diagnosis" block',
    ));
  }

  if (diagnosis.present && diagnosis.exit === 0) {
    findings.push(makeFinding(
      'BRIEF_DIAGNOSIS_PASSES',
      file,
      diagnosis.exitLine,
      'the diagnosis records an exit of 0, so nothing fails',
    ));
  }

  if (diagnosis.present && diagnosis.observedLine === null) {
    findings.push(makeFinding(
      'BRIEF_DIAGNOSIS_NO_OUTPUT',
      file,
      diagnosis.headingLine,
      'the diagnosis records no "Observed:" line',
    ));
  }

  // The boundaries table and the error codes the acceptance items name: the acceptance section is the
  // lane's one requirement block, and the contract facts come from the specification's contracts when
  // the caller measured them.
  if (acceptanceSection !== null) {
    const hasContracts = Array.isArray(opts.contracts) && opts.contracts.length > 0;
    const contractFacts = hasContracts ? contractInfo(opts.contracts) : null;
    const criteria = acceptance.map((item) => ({
      line: item.line,
      text: `${item.text}${item.check === null ? '' : ` (check: ${item.check})`}`,
    }));
    const blocks = [{
      id: null,
      line: acceptanceSection.line,
      lines: acceptanceSection.lines,
      criteria,
    }];
    findings.push(...checkBoundaries({ blocks, file, contracts: contractFacts }));
    findings.push(...checkEdgeMatrix({ blocks, file }));
    findings.push(...checkCriterionCodes({
      criteria,
      file,
      contracts: hasContracts ? contractFacts : null,
    }));
  }

  return { model, findings };
}

/**
 * Check one brief and return its findings.
 *
 * `options.text` is the brief; `options.file` and `options.status` are the ones
 * `parseBrief` documents.
 */
export function checkBrief(options = {}) {
  const opts = options !== null && typeof options === 'object' ? options : {};
  return parseBrief(opts.text, opts).findings;
}

/**
 * The word tokens a brief's behaviour and acceptance text is matched with: the
 * `## Behaviour` section and every numbered acceptance item, lowercased, split on
 * anything outside a letter, a digit and a hyphen, de-duplicated and sorted.
 *
 * This is the brief grammar's own tokenization, exported so the lane checker and
 * the merge gate read one set of words: a hyphenated word such as `sign-in` stays
 * whole and a number such as `2` stays a token of its own, so the word a run
 * reports as a trigger is the word the gate reports.
 * `## Out of Scope` is never read, because a boundary stated there is the
 * opposite of a trigger (contracts/lanes.md, "The trigger table, as data").
 */
// The deletion row's words and objects come from the shipped trigger table, so the tokenizer and
// the verdict never hold two copies of either list.
function deletionRule() {
  const table = laneTable();
  const row = table.triggers.find((entry) => entry.id === 'deletion') ?? {};
  return {
    patterns: (Array.isArray(row.patterns) ? row.patterns : []).map((pattern) => String(pattern).toLowerCase()),
    objects: (Array.isArray(row.objects) ? row.objects : []).map((object) => String(object).toLowerCase()),
  };
}

// Word forms the data-object rule accepts: the noun itself, its -s plural and the -ies plural.
function isObjectForm(token, objects) {
  return objects.some((object) => {
    if (token === object || token === `${object}s`) return true;
    return object.endsWith('y') && token === `${object.slice(0, -1)}ies`;
  });
}

// Code does not name a behaviour word: a backticked span, a call (`remove()`) or an identifier
// (`clearCompleted`, `src/item.ts`) is stripped before tokenizing, so refactoring a method is not
// read as deleting data.
function stripCode(text) {
  return String(text)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/~~~[\s\S]*?~~~/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/\b[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\s*\([^)]*\)/g, ' ')
    .replace(/\b[A-Za-z_$][\w$]*[A-Z_$][\w$]*\b/g, ' ')
    .replace(/\b[A-Za-z_$][\w$]*_[\w$]+\b/g, ' ')
    .replace(/\b[A-Za-z0-9_-]+(?:[./\\][A-Za-z0-9_-]+)+\b/g, ' ');
}

function tokensOf(text) {
  return String(text).toLowerCase().split(/[^a-z0-9-]+/).filter((token) => token !== '');
}

// The one tokenizer every word fact reads: non-deletion words are kept as written, and a deletion
// word is kept only when its clause names a data object, so "remove the `remove()` method" is a
// refactor while "delete the item record" is a deletion.
export function wordsOf(text) {
  const { patterns, objects } = deletionRule();
  const words = new Set();
  for (const clause of stripCode(text).split(/[.!?;:,\n]+/)) {
    const tokens = tokensOf(clause);
    const objectPresent = tokens.some((token) => isObjectForm(token, objects));
    for (const token of tokens) {
      if (!objectPresent && matchesWord(patterns, token)) {
        continue;
      }
      words.add(token);
    }
  }
  return [...words].sort();
}

export function briefWords(text) {
  const { model } = parseBrief(typeof text === 'string' ? text : '');
  const sections = [model.sections.behaviour, ...model.acceptance.map((item) => item.text)];
  const words = new Set();
  for (const section of sections) {
    for (const word of wordsOf(section)) {
      words.add(word);
    }
  }
  return [...words].sort();
}
