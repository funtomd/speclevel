// `tasks.md` checker: task numbers, block fields, owners and coverage.
//
// Pure: text in, findings out. It reads no file, spawns nothing and prints
// nothing. Requirement identifiers compare as strings, so requirement `1` and
// requirement `10` never collide and a reference `1.10` resolves to requirement
// `1`, not to a numeric `1.1`.

import { makeFinding } from '../findings.js';
import { TASK_TESTS, parseTaskBlock, parseTaskLine, parseTasks } from '../markers.js';
import { PLACEHOLDER_MARKERS } from './intent.js';

// The last value of each width band, so the check fires strictly above them: six to eight is a
// warning and nine or more is critical (specs/task-width/contracts/width.md).
export const TASK_PATHS_WARN = 5;
export const TASK_PATHS_CRITICAL = 8;

// The last value of each size band, for the same reason: a specification at twelve requirements and
// twenty tasks is legal, and one more of either is the `SPEC_TOO_LARGE` warning. A specification is
// read whole on every pass, so its size is the cost every later task pays.
export const SPEC_REQUIREMENTS_WARN = 12;
export const SPEC_TASKS_WARN = 20;

const FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*(.*)$/;
const OUTPUTS = /^\s*-\s*Outputs:/;
const INPUTS = /^\s*-\s*Inputs:/;
const TYPE = /^\s*-\s*_Type:/;

function splitLines(text) {
  return String(text ?? '').split(/\r?\n/);
}

// The part of a reference before its first dot is the requirement number; a light plan's bare
// acceptance unit `1` is its own requirement number.
function requirementOf(ref) {
  const cut = ref.indexOf('.');
  return cut === -1 ? ref : ref.slice(0, cut);
}

// 1-based line numbers inside a fenced code block. The task-shaped lines in a
// fence are code, so neither a task nor a malformed checkbox lives there.
function fencedLines(lines) {
  const inside = new Set();
  let fence = null;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].replace(/\r$/, '');
    const match = FENCE.exec(line);
    if (fence === null) {
      if (match !== null) {
        fence = { char: match[1][0], length: match[1].length };
        inside.add(index + 1);
      }
      continue;
    }
    inside.add(index + 1);
    if (
      match !== null &&
      match[2].trim() === '' &&
      match[1][0] === fence.char &&
      match[1].length >= fence.length
    ) {
      fence = null;
    }
  }
  return inside;
}

function fieldPresent(blockLines, pattern) {
  return blockLines.some((line) => pattern.test(line.replace(/\r$/, '')));
}

// The raw value of the `_Tests:` line, or null when the block carries none. The trailing `_` of the
// markdown-italic form (`_Tests: yes_`) is grammar, not value, exactly as markers.js reads it; a
// placeholder marker in the value (`TBD`, `NEEDS CLARIFICATION`, ...) is the author's unanswered
// slot, so the fresh block an `add` appends stays red by its requirement line alone.
function testValue(blockLines) {
  for (const line of blockLines) {
    const match = /^\s*-\s*_Tests:\s*(.*)$/.exec(line.replace(/\r$/, ''));
    if (match !== null) {
      const value = match[1].trim();
      return value.endsWith('_') ? value.slice(0, -1).trimEnd() : value;
    }
  }
  return null;
}

function isPlaceholder(value) {
  return PLACEHOLDER_MARKERS.some((marker) => value.includes(marker));
}

// A task marked `- [ ]*` or carrying `(optional)` in its title may be left unbuilt, so it is not
// required to declare its tests.
function isOptionalTask(task, headerLine) {
  if (/^- \[[ ~x]\]\*/.test(String(headerLine ?? '').replace(/\r$/, ''))) {
    return true;
  }
  return /\(optional\)/i.test(String(task.title ?? ''));
}

// A documentation task: `_Type: docs`, or an untyped task whose every named path is a document
// (`docs/` or a `.md` file). Such a task writes prose, so it is not required to declare tests.
function isDocsTask(task) {
  if (task.type === 'docs') {
    return true;
  }
  if (task.type !== null) {
    return false;
  }
  const paths = [...task.files, ...task.outputs];
  return paths.length > 0 && paths.every((path) => path.startsWith('docs/') || path.endsWith('.md'));
}

function compareFindings(a, b) {
  if (a.file !== b.file) {
    return a.file < b.file ? -1 : 1;
  }
  const left = a.line === null || a.line === undefined ? null : a.line;
  const right = b.line === null || b.line === undefined ? null : b.line;
  if (left !== right) {
    if (left === null) return -1;
    if (right === null) return 1;
    return left - right;
  }
  if (a.code !== b.code) {
    return a.code < b.code ? -1 : 1;
  }
  return 0;
}

// Every task line in document order, with the block that starts on it. A
// repeated number is resolved from its own line because `parseTasks.items`
// keeps only the first block for an identity.
function taskBlocks(lines, parsed) {
  const blocks = [];
  const entries = Array.from(parsed.byLine.entries()).sort((a, b) => a[0] - b[0]);
  for (const [line, number] of entries) {
    const cached = parsed.items.get(number);
    if (cached !== undefined && cached.line === line) {
      blocks.push({ task: cached, lines: lines.slice(cached.block.start - 1, cached.block.end) });
      continue;
    }
    const block = parseTaskBlock(lines, line - 1);
    const blockLines = lines.slice(block.start - 1, block.end);
    const task = parseTaskLine(blockLines.join('\n'), line);
    blocks.push({
      task: { ...task, number, line, block: { start: block.start, end: block.end } },
      lines: blockLines,
    });
  }
  return blocks;
}

export function checkTasks({ text, file = 'tasks.md', requirementNumbers = null, tasks, requirementsFile = 'intent.md', evidence = 'required' } = {}) {
  const source = text === null || text === undefined ? '' : String(text);
  const lines = splitLines(source);
  // A `_Tests:` line is a requirement only under `evidence: required`; the mode's default here is the
  // strict reading, so a caller that names none keeps today's check. `checkSpec` passes the mode it
  // read from the primary artifact.
  const testsRequired = evidence !== 'optional';
  const requirementSource = typeof requirementsFile === 'string' && requirementsFile !== ''
    ? requirementsFile
    : 'intent.md';
  const parsed =
    tasks !== null && typeof tasks === 'object' && tasks.items instanceof Map
      ? tasks
      : parseTasks(source);
  const findings = [];
  const tasksByLine = taskBlocks(lines, parsed);

  if (tasksByLine.length === 0) {
    findings.push(makeFinding('TASK_NO_TASKS', file, null, 'tasks.md contains no task line'));
  }

  // The size guard. Both counts are what a later pass re-reads in full, so each has a ceiling; the
  // message names the count and the ceiling, and the level is a warning because a large feature is
  // legal and `--strict` is how a project chooses to fail it.
  const requirementCount = Array.isArray(requirementNumbers) ? requirementNumbers.length : 0;
  if (requirementCount > SPEC_REQUIREMENTS_WARN) {
    findings.push(
      makeFinding(
        'SPEC_TOO_LARGE',
        requirementSource,
        null,
        `${requirementSource} declares ${requirementCount} requirements, more than ${SPEC_REQUIREMENTS_WARN}: split the specification, because every later pass reads all of them`,
      ),
    );
  }
  if (tasksByLine.length > SPEC_TASKS_WARN) {
    findings.push(
      makeFinding(
        'SPEC_TOO_LARGE',
        file,
        null,
        `${file} declares ${tasksByLine.length} tasks, more than ${SPEC_TASKS_WARN}: split the specification into smaller ones, because every later pass reads all of them`,
      ),
    );
  }

  // A task number is an identity: its second copy is a defect at that line.
  const seen = new Map();
  for (const { task } of tasksByLine) {
    if (seen.has(task.number)) {
      findings.push(
        makeFinding(
          'TASK_DUP_NUMBER',
          file,
          task.line,
          `task number ${task.number} already appears on line ${seen.get(task.number)}`,
        ),
      );
    } else {
      seen.set(task.number, task.line);
    }
  }

  // A gap is a missing number below the highest one, named individually.
  const numbers = new Set(tasksByLine.map(({ task }) => task.number));
  const highest = Array.from(numbers).reduce((max, number) => {
    const value = Number(number);
    return Number.isFinite(value) && value > max ? value : max;
  }, 0);
  for (let number = 1; number <= highest; number += 1) {
    if (!numbers.has(String(number))) {
      findings.push(makeFinding('TASK_NUMBER_GAP', file, null, `missing task number ${number}`));
    }
  }

  const declaredOutputs = new Map();
  const referencedRequirements = new Set();
  const knownRequirements =
    Array.isArray(requirementNumbers) ? new Set(requirementNumbers.map(String)) : null;

  for (const { task, lines: blockLines } of tasksByLine) {
    if (task.files.length === 0) {
      findings.push(makeFinding('TASK_NO_FILES', file, task.line, `task ${task.number} declares no file`));
    }
    // A block's width is the distinct paths on its Files and Outputs lines; Inputs contributes
    // nothing, a path named on both lines counts once, and a block with no file line is already
    // TASK_NO_FILES rather than also a width finding.
    if (task.files.length > 0) {
      const counted = new Set([...task.files, ...task.outputs]).size;
      if (counted > TASK_PATHS_CRITICAL) {
        findings.push(
          makeFinding(
            'TASK_IS_A_WAVE',
            file,
            task.line,
            `task ${task.number} names ${counted} paths across Files and Outputs, more than eight: split it into a wave of tasks, because at that width it already is one`,
          ),
        );
      } else if (counted > TASK_PATHS_WARN) {
        findings.push(
          makeFinding(
            'TASK_TOO_WIDE',
            file,
            task.line,
            `task ${task.number} names ${counted} paths across Files and Outputs, more than five: split the block into a wave of tasks`,
          ),
        );
      }
    }

    const hasOutputs = fieldPresent(blockLines, OUTPUTS);
    const hasInputs = fieldPresent(blockLines, INPUTS);
    if (!hasOutputs || !hasInputs) {
      const missing = [];
      if (!hasOutputs) missing.push('Outputs:');
      if (!hasInputs) missing.push('Inputs:');
      findings.push(
        makeFinding(
          'TASK_NO_IO',
          file,
          task.line,
          `task ${task.number} declares no ${missing.join(' and no ')}`,
        ),
      );
    }

    if (task.refs.length === 0) {
      findings.push(
        makeFinding(
          'TASK_NO_REQUIREMENTS_REF',
          file,
          task.line,
          `task ${task.number} references no requirement`,
        ),
      );
    }

    for (const ref of task.refs) {
      referencedRequirements.add(requirementOf(ref));
      if (knownRequirements !== null && !knownRequirements.has(requirementOf(ref))) {
        findings.push(
          makeFinding(
            'TASK_UNKNOWN_REQUIREMENT',
            file,
            task.line,
            `task ${task.number} references requirement ${requirementOf(ref)}, which ${requirementSource} does not define`,
          ),
        );
      }
    }

    if (!fieldPresent(blockLines, TYPE)) {
      findings.push(makeFinding('TASK_NO_TYPE', file, task.line, `task ${task.number} declares no _Type:`));
    }
    // An optional task and a documentation task may be left unbuilt or write no code, so neither is
    // required to declare a test line. Under `evidence: optional` the line itself is optional; a value
    // outside yes, no and mvp is still a defect in either mode, an unanswered placeholder is not.
    const testsValue = testValue(blockLines);
    const legalTests = testsValue !== null
      && (TASK_TESTS.includes(testsValue) || isPlaceholder(testsValue));
    if (!isOptionalTask(task, blockLines[0]) && !isDocsTask(task)) {
      if (testsRequired && testsValue === null) {
        findings.push(
          makeFinding('TASK_NO_TESTS', file, task.line, `task ${task.number} declares no _Tests:`),
        );
      } else if (testsValue !== null && !legalTests) {
        findings.push(
          makeFinding(
            'TASK_NO_TESTS',
            file,
            task.line,
            `task ${task.number} declares no legal _Tests: (yes, no or mvp)`,
          ),
        );
      }
    }

    if (task.marker === '~' && task.owner === null) {
      findings.push(
        makeFinding('TASK_NO_OWNER', file, task.line, `claimed task ${task.number} records no owner`),
      );
    }
    if (task.marker !== '~' && task.owner !== null) {
      findings.push(
        makeFinding(
          'TASK_STALE_OWNER',
          file,
          task.line,
          `task ${task.number} carries the owner ${task.owner} while its marker is [${task.marker}]`,
        ),
      );
    }

    for (const output of task.outputs) {
      if (declaredOutputs.has(output)) {
        findings.push(
          makeFinding(
            'TASK_DUPLICATE_OUTPUT',
            file,
            task.line,
            `output "${output}" is already declared by task ${declaredOutputs.get(output)}`,
          ),
        );
      } else {
        declaredOutputs.set(output, task.number);
      }
    }

    // `Modifies:` names the outputs the task changes rather than creates. A path it names that the
    // block does not also claim to write is a change nobody declared, so it is one warning per task
    // naming every such path.
    const modifies = Array.isArray(task.modifies) ? task.modifies : [];
    const unknown = modifies.filter((changed) => !task.outputs.includes(changed));
    if (unknown.length > 0) {
      findings.push(
        makeFinding(
          'TASK_MODIFIES_UNKNOWN',
          file,
          task.line,
          `task ${task.number} changes paths its Outputs line does not name: ${unknown.join(', ')}`,
        ),
      );
    }
  }

  if (knownRequirements !== null) {
    // Any task that references a requirement covers it, optional or not: marking the deferring task
    // optional is how a requirement nobody will build stops being reported uncovered.
    for (const number of knownRequirements) {
      if (!referencedRequirements.has(number)) {
        findings.push(
          makeFinding(
            'COVERAGE_UNCOVERED_REQUIREMENT',
            file,
            null,
            `requirement ${number} is referenced by no task`,
          ),
        );
      }
    }
  }

  // A `- [` line at column 0 that is not a task line is a broken checkbox.
  const fenced = fencedLines(lines);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].replace(/\r$/, '');
    const lineNumber = index + 1;
    if (fenced.has(lineNumber) || !line.startsWith('- [')) {
      continue;
    }
    if (!parsed.byLine.has(lineNumber)) {
      findings.push(
        makeFinding(
          'TASK_MALFORMED_CHECKBOX',
          file,
          lineNumber,
          'checkbox line does not match "- [ ] N. Title"',
        ),
      );
    }
  }

  const open = tasksByLine.filter(({ task }) => task.marker === ' ').length;
  const claimed = tasksByLine.filter(({ task }) => task.marker === '~').length;
  const done = tasksByLine.filter(({ task }) => task.marker === 'x').length;

  findings.push(makeFinding('TASK_STATUS', file, null, `open ${open}, claimed ${claimed}, done ${done}`));
  if (claimed > 0) {
    findings.push(makeFinding('TASK_IN_PROGRESS', file, null, `claimed ${claimed}`));
  }

  findings.sort(compareFindings);
  return findings;
}
