// The context bundle builder: the five sections one task needs, assembled from
// the specification text alone (Requirement 21, contracts/cli.md).
//
// Pure by contract: text in, a payload and its Markdown out. This module reads no
// filesystem, spawns nothing and prints nothing. The command owns the disk and
// hands in the task block, the two spec texts and the contract texts it read.

import { parseBrief } from './checker/brief.js';
import { parseRequirements } from './checker/intent.js';
import { parseSections } from './checker/architecture.js';
import { parseQuestions } from './checker/grill.js';
import { parseFrontmatter } from './frontmatter.js';

// A flat contract path a task may name: `contracts/<name>.md`, one segment.
const CONTRACT_REF = /^contracts\/[^/\\]+\.md$/;
// The task's own `_Requirements:` line inside its block.
const REQUIREMENTS_FIELD = /^\s*-\s*_Requirements:\s*(.*)$/;
// The task's own `Files:` line, whose list the evidence may replace.
const FILES_FIELD = /^(\s*)-\s*Files:\s*(.*)$/;
const H2 = /^##\s/;
const H3 = /^###\s/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

function asText(value) {
  return value === null || value === undefined ? '' : String(value);
}

function stripCr(line) {
  return line.endsWith('\r') ? line.slice(0, -1) : line;
}

function splitLines(text) {
  return asText(text).split(/\r?\n/);
}

function normalizeDir(dir) {
  const raw = asText(dir).replace(/\\/g, '/').replace(/^\.\//, '');
  if (raw === '.' || raw === '') return '';
  return raw.replace(/\/+$/, '');
}

function isContractRef(target) {
  if (!CONTRACT_REF.test(target)) {
    return false;
  }
  const name = target.slice('contracts/'.length, -'.md'.length);
  return name !== '.' && name !== '..';
}

// A contract one of the task's lines names, as the specification-relative path the bundle reads:
// `contracts/<name>.md` as written, or rooted at the project (`specs/<spec>/contracts/<name>.md`), the
// same two spellings the scope comparison accepts. Anything else names no contract of this unit.
export function contractRefOf(target, specDir) {
  const raw = asText(target).replace(/\\/g, '/').replace(/^\.\//, '');
  const dir = normalizeDir(specDir);
  const at = dir === '' ? -1 : raw.indexOf(`${dir}/`);
  const path = at === -1 ? raw : raw.slice(at + dir.length + 1);
  return isContractRef(path) ? path : null;
}

// The contracts a task names, on its `Files:` line and on its `Inputs:` line - both are paths it
// reads, so both count - in the order it names them and without duplicates. The one rule the bundle
// builders of `context`, `claim` and `start` all read a task's contracts by.
export function taskContractRefs(task, specDir) {
  const named = [
    ...(task && Array.isArray(task.files) ? task.files : []),
    ...(task && Array.isArray(task.inputs) ? task.inputs : []),
  ];
  const refs = [];
  for (const target of named) {
    const ref = contractRefOf(target, specDir);
    if (ref !== null && !refs.includes(ref)) {
      refs.push(ref);
    }
  }
  return refs;
}

// The task's own lines `block.start..block.end`, 1-based and inclusive, as one
// LF-normalised string.
function taskBlockText(taskText, task) {
  const block = task && typeof task === 'object' ? task.block : null;
  if (block === null || typeof block !== 'object') {
    return '';
  }
  const { start, end } = block;
  if (!Number.isInteger(start) || !Number.isInteger(end) || end < start) {
    return '';
  }
  const lines = splitLines(taskText);
  return lines.slice(start - 1, end).map(stripCr).join('\n');
}

// A non-empty evidence file list, or null when the record is absent, empty or
// unusable: the evidence is optional and the task block stays in charge.
function normalizeEvidence(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const files = Array.isArray(value.files) ? value.files.map(String) : [];
  if (files.length === 0) {
    return null;
  }
  return { files, source: asText(value.source) || 'evidence' };
}

// Requirement 30.5: the evidence list replaces the task's `Files:` line, and one
// short line names the source so the reader can see which list won.
function taskBlockWithEvidence(blockText, evidence) {
  const text = asText(blockText).replace(/\r/g, '').trim();
  if (evidence === null) {
    return text;
  }
  const list = evidence.files.map((file) => `\`${file}\``).join(', ');
  const note = `_files from ${evidence.source}_`;
  const out = [];
  let replaced = false;
  for (const line of text.split('\n')) {
    const match = FILES_FIELD.exec(line);
    if (!replaced && match !== null) {
      out.push(`${match[1]}- Files: ${list}`);
      out.push(`${match[1]}  ${note}`);
      replaced = true;
      continue;
    }
    out.push(line);
  }
  if (!replaced) {
    out.push(`- Files: ${list}`);
    out.push(`  ${note}`);
  }
  return out.join('\n');
}

// The task's own `_Requirements:` references, keyed by the requirement each names: a reference that
// carries a criterion number (`4.2`) means that one criterion, and a bare `4` means the whole
// requirement with every criterion it holds. A block with no `_Requirements:` line falls back to the
// refs the marker reader parsed, under the same rule.
function requirementSelection(blockText, task) {
  const selection = new Map();
  const add = (ref) => {
    const match = /^(\d+)(?:\.(\d+)[a-z]?)?$/.exec(String(ref).trim());
    if (match === null) {
      return;
    }
    if (match[2] === undefined) {
      selection.set(match[1], null);
      return;
    }
    const known = selection.get(match[1]);
    if (known === null) {
      return;
    }
    if (known === undefined) {
      selection.set(match[1], new Set([match[2]]));
    } else {
      known.add(match[2]);
    }
  };
  for (const raw of splitLines(blockText)) {
    const match = REQUIREMENTS_FIELD.exec(stripCr(raw));
    if (match === null) {
      continue;
    }
    for (const part of match[1].trim().replace(/_$/, '').split(',')) {
      add(part);
    }
  }
  if (selection.size === 0 && task && Array.isArray(task.refs)) {
    for (const ref of task.refs) {
      add(ref);
    }
  }
  return selection;
}

// The list number a criterion line carries, or null when the line is not a numbered criterion.
function criterionNumber(line) {
  const match = /^\s*(\d+)\.\s+\S/.exec(line);
  return match === null ? null : match[1];
}

// The marker one line above the criteria: the criteria of this requirement the task names, in the
// order the task names them. The block itself is never narrowed — a few hundred bytes of criteria are
// cheaper than a worker who never saw a fact.
function ownedMarker(requirement, wanted) {
  if (wanted === null) {
    return '';
  }
  const numbers = [...wanted].sort((a, b) => Number(a) - Number(b));
  return ` (this task owns ${numbers.map((number) => `${requirement.number}.${number}`).join(', ')})`;
}

// Every selected `### Requirement N:` block, cut from its heading to the next
// `### ` or `## ` heading, with its whole body verbatim. A task that names one criterion of a
// requirement gets the whole requirement and a marker naming the criteria it owns; the `checks` it
// collects stay the criteria it named, because the verification list is the task's own.
function selectRequirements(intentText, selection) {
  if (selection.size === 0) {
    return [];
  }
  const { requirements } = parseRequirements(intentText);
  const lines = splitLines(intentText);
  const selected = [];
  for (const requirement of requirements) {
    if (!selection.has(String(requirement.number))) {
      continue;
    }
    const wanted = selection.get(String(requirement.number));
    const owned = wanted === null
      ? requirement.criteria
      : requirement.criteria.filter((criterion) => wanted.has(criterionNumber(criterion.text)));
    const start = requirement.line - 1;
    let end = lines.length;
    for (let index = start + 1; index < lines.length; index += 1) {
      const line = stripCr(lines[index]);
      if (H3.test(line) || H2.test(line)) {
        end = index;
        break;
      }
    }
    const body = lines.slice(start, end).map(stripCr);
    const marker = ownedMarker(requirement, wanted);
    if (marker !== '') {
      body[0] = `${body[0].replace(/\s+$/, '')}${marker}`;
    }
    const text = body.join('\n').replace(/\s+$/, '');
    const checks = owned.map((criterion) => criterion.checkRef).filter(Boolean);
    selected.push({
      heading: `Requirement ${requirement.number}: ${requirement.title}${marker}`,
      text,
      checks,
    });
  }
  return selected;
}

// True when the specification is the light lane: its description lives in brief.md (a brief whose
// frontmatter declares `kind: light`, or a brief with no intent to read).
function isLightSpec(intentText, briefText) {
  const parsed = parseFrontmatter(asText(briefText));
  if (parsed.ok && typeof parsed.fields.kind === 'string' && parsed.fields.kind.trim() === 'light') {
    return true;
  }
  return asText(intentText).trim() === '' && asText(briefText).trim() !== '';
}

// The light lane's requirement block: the brief's own `## Behaviour` text and numbered
// `## Acceptance` items, verbatim, under level-three headings. A task's `_Requirements:` line is
// accepted on the light lane as well; the whole brief block is shown either way.
function briefRequirementBlocks(briefText) {
  const sections = parseSections(briefText);
  const blocks = [];
  for (const title of ['Behaviour', 'Acceptance']) {
    const section = sections.find((candidate) => candidate.title === title);
    const body = section === undefined ? '' : asText(section.body).replace(/\r/g, '').trim();
    if (body === '') {
      continue;
    }
    blocks.push({ heading: title, text: `### ${title}\n\n${body}`, checks: [] });
  }
  return blocks;
}

// The light lane's question log is `grill.md` when the specification carries one; the brief's
// `Questions:` line holds only the no-questions answer, so answered questions are the decisions.
function selectLightDecisions(grillText) {
  if (asText(grillText).trim() === '') {
    return [];
  }
  return parseQuestions(grillText)
    .filter((question) => question.answered)
    .map((question) => ({ id: question.id, text: question.text, answer: question.answer }));
}

// The commands of the brief's own `## Verification` block, read by the brief grammar's owner.
function briefVerificationCommands(briefText) {
  if (asText(briefText).trim() === '') {
    return [];
  }
  return parseBrief(briefText, { file: 'brief.md' }).model.sections.verification;
}

// `## Overview` always, plus every level-two section whose body mentions one of
// the task's paths, in document order, once each.
function selectArchitecture(architectureText, files) {
  const sections = parseSections(architectureText);
  const selected = [];
  for (const section of sections) {
    const body = asText(section.body).replace(/\r/g, '');
    const mentions = files.some((file) => file !== '' && body.includes(file));
    if (section.title === 'Overview' || mentions) {
      selected.push({ title: section.title, text: sectionHeading(section, body) });
    }
  }
  return selected;
}

function sectionHeading(section, body) {
  const title = `## ${section.title}`;
  return body === '' ? title : `${title}\n${body}`.replace(/\s+$/, '');
}

// The fenced commands of one level-two section, one entry per line, with blank
// lines and `#` comments dropped.
export function selectCommands(architectureText, title) {
  const section = parseSections(architectureText).find((candidate) => candidate.title === title);
  if (section === undefined) {
    return [];
  }
  const lines = splitLines(section.body);
  const commands = [];
  let fenceChar = null;
  let fenceLength = 0;
  for (const raw of lines) {
    const line = stripCr(raw);
    const fence = FENCE.exec(line);
    if (fenceChar === null) {
      if (fence !== null) {
        fenceChar = fence[1][0];
        fenceLength = fence[1].length;
      }
      continue;
    }
    if (fence !== null && fence[1][0] === fenceChar && fence[1].length >= fenceLength) {
      fenceChar = null;
      fenceLength = 0;
      continue;
    }
    const command = line.trim();
    if (command === '' || command.startsWith('#')) {
      continue;
    }
    commands.push(command);
  }
  return commands;
}

// The contracts the task names: existing ones verbatim, and the names of those
// that are absent so the section can say so instead of refusing. A task names a contract on its
// `Files:` line or on its `Inputs:` line, and both are paths it reads, so both count.
function selectContracts(files, contractTexts, specDir) {
  const byPath = new Map();
  for (const entry of contractTexts) {
    if (entry && typeof entry.path === 'string') {
      const ref = contractRefOf(entry.path, specDir);
      if (ref !== null) {
        byPath.set(ref, asText(entry.text));
      }
    }
  }
  const included = [];
  const absent = [];
  for (const target of files) {
    const ref = contractRefOf(target, specDir);
    if (ref === null) {
      continue;
    }
    if (byPath.has(ref)) {
      included.push({ path: ref, text: byPath.get(ref) });
    } else {
      absent.push(ref);
    }
  }
  return { included, absent };
}

function dedupe(values) {
  const seen = new Set();
  const out = [];
  for (const value of values) {
    if (!seen.has(value)) {
      seen.add(value);
      out.push(value);
    }
  }
  return out;
}

function renderVerification(commands, checks) {
  const parts = [];
  if (commands.length > 0) {
    parts.push(`\`\`\`bash\n${commands.join('\n')}\n\`\`\``);
  }
  if (checks.length > 0) {
    parts.push(`Checks:\n\n${checks.map((check) => `- ${check}`).join('\n')}`);
  }
  return parts.join('\n\n');
}

// True when a grill answer's Change paragraph names one of the task's requirement references: a
// criterion `N.M` it owns, or the `Requirement N` that owns it. A bare `N` selects every criterion
// of that requirement, so a change naming any `N.M` belongs to the task.
function changeNamesRequirement(change, selection) {
  const text = asText(change);
  for (const [major, minors] of selection) {
    if (new RegExp(`\\bRequirement\\s+${major}\\b`, 'i').test(text)) {
      return true;
    }
    if (minors === null) {
      if (new RegExp(`(?<![\\d.])${major}\\.\\d+\\b`).test(text)) {
        return true;
      }
    } else {
      for (const minor of minors) {
        if (new RegExp(`(?<![\\d.])${major}\\.${minor}\\b`).test(text)) {
          return true;
        }
      }
    }
  }
  return false;
}

// True when a Change paragraph names one of the contracts the task lists: its path or its file name.
function changeNamesContract(change, contractRefs) {
  const text = asText(change);
  for (const ref of contractRefs) {
    if (text.includes(ref)) {
      return true;
    }
    const base = ref.split('/').pop();
    if (base !== '' && base !== ref && text.includes(base)) {
      return true;
    }
  }
  return false;
}

// The answers of `grill.md` whose Change names this task's requirement, criterion or contract, in
// document order. Each keeps the question heading and the answer verbatim.
function selectDecisions(grillText, selection, contractRefs) {
  if (asText(grillText).trim() === '') {
    return [];
  }
  return parseQuestions(grillText)
    .filter((question) => question.answered
      && (changeNamesRequirement(question.change, selection)
        || changeNamesContract(question.change, contractRefs)))
    .map((question) => ({
      id: question.id,
      text: question.text,
      answer: question.answer,
    }));
}

function renderDecisions(decisions) {
  return decisions
    .map((decision) => `### Q${decision.id}. ${decision.text}\n\n${decision.answer}`)
    .join('\n\n');
}

// The five section descriptors, in contract order. `body` empty means the
// section has nothing to show and `note` stands in for it; a section marked `omit`
// has nothing to say at all and the renderer leaves it out — a heading with no
// content under it reads as a contradiction of the heading.
function buildSections({ specDir, requirementBlocks, decisions, architecture, contracts, blockText, commands, checks, verificationSource, heldContracts, source, light = false }) {
  const at = (name) => (specDir === '' ? name : `${specDir}/${name}`);
  const requirementBody = requirementBlocks.map((block) => block.text).filter(Boolean).join('\n\n');
  const architectureBody = architecture.map((section) => section.text).filter(Boolean).join('\n\n');

  const contractParts = [];
  for (const contract of contracts.included) {
    const text = asText(contract.text).replace(/\r/g, '').trim();
    if (text !== '') {
      contractParts.push(text);
    }
  }
  for (const absent of contracts.absent) {
    contractParts.push(`_${at(absent)} is named by this task but is absent._`);
  }

  const contractSource = contracts.included.length > 0
    ? contracts.included.map((contract) => at(contract.path)).join(', ')
    : at('contracts/');

  // The contract section says what the task reads, and nothing when the specification holds no
  // contract at all: a heading over an empty note contradicted itself in the same cell, so a task that
  // names none in a specification that holds some names them instead.
  const held = Array.isArray(heldContracts) ? heldContracts.map(String).filter((name) => name !== '') : [];
  const contractSection = contractParts.length === 0 && held.length > 0
    ? {
        key: 'contracts',
        title: 'Contracts',
        source: contractSource,
        body: '',
        note: `no contract is named by this task; the specification holds ${held.join(', ')}`,
        omit: false,
      }
    : {
        key: 'contracts',
        title: 'Contracts',
        source: contractSource,
        body: contractParts.join('\n\n'),
        note: '',
        omit: contractParts.length === 0,
      };

  const sections = [
    {
      key: 'requirements',
      title: 'Requirements',
      source: at(light ? 'brief.md' : 'intent.md'),
      body: requirementBody,
      note: '_No requirement is named by this task._',
    },
    {
      key: 'decisions',
      title: 'Decisions',
      source: at('grill.md'),
      body: decisions,
      note: '',
      omit: decisions === '',
    },
    // The light lane carries no architecture artifact; a heading with "no section matches" would
    // contradict the lane itself, so the section is omitted instead.
    ...(light ? [] : [{
      key: 'architecture',
      title: 'Architecture',
      source: at('architecture.md'),
      body: architectureBody,
      note: '_No architecture section matches this task._',
    }]),
    contractSection,
    {
      key: 'task',
      title: 'Task',
      source: at('tasks.md'),
      body: blockText.replace(/\r/g, '').trim(),
      note: '_The task block is empty._',
    },
    {
      key: 'verification',
      title: 'Verification',
      source: at(verificationSource),
      body: renderVerification(commands, checks),
      note: '_No verification command is declared for this task._',
    },
  ];
  if (source !== null && source !== undefined && source.value !== '') {
    sections.unshift({
      key: 'source',
      title: 'Request',
      source: at(source.file),
      body: source.value,
      note: '',
    });
  }
  return sections;
}

// The `source:` line of the primary artifact's frontmatter: the request the specification was
// written from. A specification without `source:` prints nothing extra.
function sourceOf(intentText, briefText) {
  for (const [file, text] of [['intent.md', intentText], ['brief.md', briefText]]) {
    const parsed = parseFrontmatter(asText(text));
    if (!parsed.ok) {
      continue;
    }
    const raw = parsed.fields.source;
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (value !== '') {
      return { value, file };
    }
  }
  return null;
}

// The headings of a payload that carries no bodies, so `renderBundle` on a bare payload still prints
// the contract order instead of nothing. The contract section is the one a bare payload omits: it
// holds no body and no listing of what the specification carries, so a heading for it would say
// nothing at all.
function defaultSections(sources) {
  const specDir = normalizeDir(sources && sources.specDir);
  const at = (name) => (specDir === '' ? name : `${specDir}/${name}`);
  return [
    { key: 'requirements', title: 'Requirements', source: at('intent.md'), body: '', note: '_No requirement is named by this task._' },
    { key: 'architecture', title: 'Architecture', source: at('architecture.md'), body: '', note: '_No architecture section matches this task._' },
    { key: 'contracts', title: 'Contracts', source: at('contracts/'), body: '', note: '', omit: true },
    { key: 'task', title: 'Task', source: at('tasks.md'), body: '', note: '_The task block is empty._' },
    { key: 'verification', title: 'Verification', source: at('architecture.md'), body: '', note: '_No verification command is declared for this task._' },
  ];
}

/**
 * Assemble the bundle payload for one task.
 *
 * `task` is a parsed task block (`src/markers.js`), `taskText` the whole
 * `tasks.md` the block is cut from, and `contractTexts` the `[{ path, text }]`
 * of the contracts the task names that exist. `heldContracts`, when given, is
 * every contract the specification holds as a specification-relative path: the
 * contract section names them when the task names none. `evidence`, when it
 * carries a non-empty `files` list, replaces the bundle's files and the task
 * section's `Files:` line (Requirement 30.5); every other section keeps the task
 * block's own list. The payload carries the five
 * required keys plus `sections`, the rendered bodies the same payload renders
 * from; a payload may carry extra keys by `contracts/schemas.md`.
 */
export function buildBundle(options = {}) {
  const input = options === null || typeof options !== 'object' ? {} : options;
  const specDir = normalizeDir(input.specDir);
  const intentText = asText(input.intentText);
  const architectureText = asText(input.architectureText);
  const grillText = asText(input.grillText);
  const taskText = asText(input.taskText);
  const task = input.task && typeof input.task === 'object' ? input.task : null;
  const contractTexts = Array.isArray(input.contractTexts) ? input.contractTexts : [];
  const evidence = normalizeEvidence(input.evidence);
  const heldContracts = Array.isArray(input.heldContracts) ? input.heldContracts : [];
  const briefText = asText(input.briefText);
  const source = sourceOf(intentText, briefText);
  const light = isLightSpec(intentText, briefText);

  const taskFiles = task && Array.isArray(task.files) ? task.files.map(String) : [];
  const taskInputs = task && Array.isArray(task.inputs) ? task.inputs.map(String) : [];
  const files = evidence === null ? taskFiles : evidence.files;
  const blockText = taskBlockWithEvidence(taskBlockText(taskText, task), evidence);
  const selection = requirementSelection(blockText, task);
  const requirementBlocks = light
    ? briefRequirementBlocks(briefText)
    : selectRequirements(intentText, selection);
  const architecture = light ? [] : selectArchitecture(architectureText, taskFiles);
  const taskContracts = taskContractRefs(task, specDir);
  const contracts = selectContracts(dedupe([...taskFiles, ...taskInputs]), contractTexts, specDir);
  const decisions = renderDecisions(
    light
      ? selectLightDecisions(grillText)
      : selectDecisions(grillText, selection, taskContracts),
  );
  // The task's own `## Verification` section is the one that proves it, so its commands come first;
  // the architecture's section follows as the specification-wide fallback, and the heading names the
  // document the commands came from. The light lane has no architecture: its brief's own block is
  // the one that proves the work.
  const taskVerify = task !== null && typeof task.verify === 'string' ? task.verify.trim() : '';
  const verifyCommands = taskVerify === '' ? [] : [taskVerify];
  const ownCommands = selectCommands(taskText, 'Verification');
  const commands = light
    ? dedupe([...verifyCommands, ...briefVerificationCommands(briefText)])
    : dedupe([...verifyCommands, ...ownCommands, ...selectCommands(architectureText, 'Verification')]);
  const verificationSource = light
    ? 'brief.md'
    : (verifyCommands.length > 0 || ownCommands.length > 0 ? 'tasks.md' : 'architecture.md');
  const checks = light ? [] : dedupe(requirementBlocks.flatMap((block) => block.checks));

  const payload = {
    task: task === null ? '' : String(task.number),
    requirements: requirementBlocks.map((block) => block.heading),
    architecture: architecture.map((section) => section.title),
    contracts: contracts.included.map((contract) => contract.path),
    files,
    verification: { commands, checks },
    ...(source === null ? {} : { source: source.value }),
  };

  payload.sections = buildSections({
    specDir,
    requirementBlocks,
    decisions,
    architecture,
    contracts,
    blockText,
    commands,
    checks,
    verificationSource,
    heldContracts,
    source,
    light,
  });

  return payload;
}

/**
 * Render a bundle payload as Markdown: the five sections in contract order, each
 * under a heading that names its source file, or a one-line note when it is empty.
 * A section marked `omit` carries nothing to say and is left out.
 */
export function renderBundle(payload, options = {}) {
  const sources = options !== null && typeof options === 'object' ? options.sources : undefined;
  const value = payload === null || typeof payload !== 'object' ? {} : payload;
  const sections = Array.isArray(value.sections) && value.sections.length > 0
    ? value.sections
    : defaultSections(sources);

  const blocks = sections
    .filter((section) => section.omit !== true)
    .map((section) => {
      const body = asText(section.body).replace(/\r/g, '').trim();
      const rendered = body === '' ? asText(section.note) : body;
      return `## ${section.title} - ${section.source}\n\n${rendered}`;
    });
  return `${blocks.join('\n\n')}\n`;
}
