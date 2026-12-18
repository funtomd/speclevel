// `intent.md` checker: required sections, requirements, placeholders and vague
// terms.
//
// Pure by contract: text in, findings out. It reads no filesystem, touches no
// process or console, and returns a finding list instead of throwing. The two
// fixed word lists mirror specs/speclevel-mvp/contracts/spec-format.md; they are
// exported so another checker imports them rather than copying or extending
// them.

import { makeFinding } from '../findings.js';
import { checkBoundaries, checkContractErrorCodes, checkCriterionCodes, contractInfo } from './boundaries.js';
import { checkEdgeMatrix } from './edge-matrix.js';
import {
  criteriaMapFrom,
  deferredByOpenTask,
  fragmentInContent,
  observableReference,
  parseCheckTarget,
  proofFinding,
  resolveCriterionTarget,
} from './proofs.js';
import { checkSourceClauses } from './source-clauses.js';

export { parseCheckTarget };

export const PLACEHOLDER_MARKERS = Object.freeze([
  'NEEDS CLARIFICATION',
  'TBD',
  'TODO',
  'FIXME',
  '???',
]);

// Sixteen Russian tokens kept as \uXXXX escapes so this file stays ASCII, then
// the nine English ones, in the order of the contract.
export const VAGUE_TERMS = Object.freeze([
  '\u0431\u044B\u0441\u0442\u0440\u043E',
  '\u0431\u044B\u0441\u0442\u0440\u044B\u0439',
  '\u0431\u044B\u0441\u0442\u0440\u0430\u044F',
  '\u0431\u044B\u0441\u0442\u0440\u043E\u0435',
  '\u043D\u0430\u0434\u0451\u0436\u043D\u043E',
  '\u043D\u0430\u0434\u0451\u0436\u043D\u044B\u0439',
  '\u043D\u0430\u0434\u0451\u0436\u043D\u0430\u044F',
  '\u0443\u0434\u043E\u0431\u043D\u043E',
  '\u0443\u0434\u043E\u0431\u043D\u044B\u0439',
  '\u0438\u043D\u0442\u0443\u0438\u0442\u0438\u0432\u043D\u043E',
  '\u043C\u0430\u0441\u0448\u0442\u0430\u0431\u0438\u0440\u0443\u0435\u043C\u043E',
  '\u043C\u0430\u0441\u0448\u0442\u0430\u0431\u0438\u0440\u0443\u0435\u043C\u044B\u0439',
  '\u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u043E',
  '\u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u044B\u0439',
  '\u044D\u0444\u0444\u0435\u043A\u0442\u0438\u0432\u043D\u043E',
  '\u044D\u0444\u0444\u0435\u043A\u0442\u0438\u0432\u043D\u044B\u0439',
  'fast',
  'robust',
  'intuitive',
  'seamless',
  'scalable',
  'secure',
  'efficient',
  'user-friendly',
  'performant',
]);

const H2 = /^##\s/;
const H3 = /^###\s/;
const H4 = /^####\s/;
const SCOPE_HEADING = /^##\s+Scope\s*$/;
const NON_GOALS_HEADING = /^##\s+Non-Goals\s*$/;
const OUT_OF_SCOPE_HEADING = /^##\s+Out of Scope\s*$/;
const REQUIREMENT_HEADING = /^###\s+Requirement\s+(\d+):\s*(.*)$/;
const ACCEPTANCE_HEADING = /^####\s+Acceptance Criteria\s*$/;
const CRITERION = /^\s*\d+\.\s+\S/;
// A list item of any kind: the next bullet is the criterion block's boundary, exactly as the next
// numbered criterion is, so a check written under the next item is never read as this one's.
const LIST_ITEM = /^\s*[-*+]\s/;
const CHECK_REFERENCE = /\(check:\s*([^)]*)\)/;
// The second proof form a criterion may name: a behaviour a reviewer confirms by reading or running
// the app, written `(observable: <short text>)`. It has no file to resolve and no fragment to match,
// so it satisfies the proof rule and nothing else.


// A word boundary that keeps `todo-cli` one word: a letter, a digit, `_` or `-`
// on either side means the match is part of a longer token. `\b` cannot be used
// because it treats Cyrillic letters as non-word characters.
const WORD_CHAR = '[\\p{L}\\p{N}_-]';

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function wordPattern(term) {
  return new RegExp(`(?<!${WORD_CHAR})${escapeRegExp(term)}(?!${WORD_CHAR})`, 'iu');
}

const PLACEHOLDER_PATTERNS = PLACEHOLDER_MARKERS.map((marker) =>
  marker === '???'
    ? { marker, pattern: null }
    : { marker, pattern: wordPattern(marker) },
);

const VAGUE_PATTERNS = VAGUE_TERMS.map((term) => ({ term, pattern: wordPattern(term) }));

function asText(text) {
  if (text === null || text === undefined) {
    return '';
  }
  return typeof text === 'string' ? text : String(text);
}

function splitLines(text) {
  return asText(text).split('\n');
}

function checkReference(line) {
  const match = CHECK_REFERENCE.exec(line);
  if (match === null) {
    return null;
  }
  const value = match[1].trim();
  return value === '' ? null : value;
}

function findPlaceholder(line) {
  for (const entry of PLACEHOLDER_PATTERNS) {
    const found = entry.pattern === null ? line.includes(entry.marker) : entry.pattern.test(line);
    if (found) {
      return entry.marker;
    }
  }
  return null;
}

function findVagueTerm(line) {
  for (const entry of VAGUE_PATTERNS) {
    if (entry.pattern.test(line)) {
      return entry.term;
    }
  }
  return null;
}

/**
 * Split the requirements out of an `intent.md` text.
 *
 * A requirement block runs from its `### Requirement <N>: <title>` heading to the
 * next `### ` or `## ` heading. A criterion block runs from `#### Acceptance
 * Criteria` to the next `#### `, `### ` or `## ` heading, and a criterion is a
 * line matching `/^\s*\d+\.\s+\S/` inside it. `number` stays a string, lines are
 * 1-based, and `checkRef` is the trimmed text of `(check: ...)` or null.
 *
 * A criterion's own block is its line plus the indented continuation lines under it, and a proof may
 * sit anywhere in that block: a long criterion wrapped over two lines carries its `(check: ...)` on
 * the second one, and the parser reads it as that criterion's. The block ends at the next list item,
 * the next numbered criterion, a heading or a blank line, so a proof written under the next criterion
 * is never stolen by the previous one.
 */
export function parseRequirements(text) {
  const lines = splitLines(text);
  const requirements = [];
  const headings = { scope: null, nonGoals: null, outOfScope: null };
  let current = null;
  let inCriteria = false;

  // The lines that belong to the criterion at `index`: its own line and every indented line under it
  // that starts no block of its own.
  const blockAt = (index) => {
    const block = [lines[index].replace(/\r$/, '')];
    let next = index + 1;
    while (next < lines.length) {
      const continuation = lines[next].replace(/\r$/, '');
      if (continuation.trim() === '' || !/^\s/.test(continuation)) {
        break;
      }
      if (CRITERION.test(continuation) || LIST_ITEM.test(continuation)) {
        break;
      }
      block.push(continuation);
      next += 1;
    }
    return block.join('\n');
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].replace(/\r$/, '');
    const lineNumber = index + 1;

    if (H2.test(line)) {
      current = null;
      inCriteria = false;
      if (SCOPE_HEADING.test(line)) {
        headings.scope = lineNumber;
      } else if (NON_GOALS_HEADING.test(line)) {
        headings.nonGoals = lineNumber;
      } else if (OUT_OF_SCOPE_HEADING.test(line)) {
        headings.outOfScope = lineNumber;
      }
      continue;
    }

    if (H3.test(line)) {
      current = null;
      inCriteria = false;
      const match = REQUIREMENT_HEADING.exec(line);
      if (match !== null) {
        current = { number: match[1], title: match[2].trim(), line: lineNumber, criteria: [] };
        requirements.push(current);
      }
      continue;
    }

    if (H4.test(line)) {
      inCriteria = current !== null && ACCEPTANCE_HEADING.test(line);
      continue;
    }

    if (inCriteria && current !== null && CRITERION.test(line)) {
      const block = blockAt(index);
      current.criteria.push({
        line: lineNumber,
        text: line,
        block,
        checkRef: checkReference(block),
        hasNumber: true,
      });
    }
  }

  return { requirements, headings };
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
    return left < right ? -1 : 1;
  }
  if (a.code !== b.code) {
    return a.code < b.code ? -1 : 1;
  }
  return 0;
}

/**
 * Check one `intent.md` text and return its findings, sorted by line (null
 * first) then code. A missing or empty text is a single INTENT_MISSING finding:
 * the other checks describe a file that exists.
 *
 * `tree` is the Tree port, rooted at the project root. A criterion written as
 * `(check: <file> > <test>)` resolves `<file>` through it and requires `<test>`
 * to appear in that file's text; without a tree only the grammar is judged (the
 * INTENT_CHECK_UNNAMED warning still applies, the two file checks are skipped).
 */
export function checkIntent(options = {}) {
  const input = options !== null && typeof options === 'object' ? options : {};
  const file = typeof input.file === 'string' && input.file !== '' ? input.file : 'intent.md';
  const tree = input.tree ?? null;
  const tasks = input.tasks ?? null;
  const grill = input.grill ?? null;
  // The phase a spec check runs in: `check` (authoring), `close` or `gate`.
  const phase = input.phase === 'close' || input.phase === 'gate' ? input.phase : 'check';
  // Approval-time checks (finalize, close, gate, record) judge every proof as it stands: an open
  // task's declared output is not yet a proof, so the deferral does not apply.
  const requireProofs = input.requireProofs === true || phase === 'close' || phase === 'gate';
  const deferTasks = requireProofs ? [] : tasks;
  const canRead = tree !== null && tree !== undefined
    && typeof tree.exists === 'function' && typeof tree.read === 'function';
  const findings = [];
  const seen = new Set();

  const SCRIPT_EXTENSION = /\.(?:mjs|cjs|js|jsx|ts|tsx|gd|gdscript|py|ps1|sh|bat|cmd|json)$/i;
  const checkCommandFiles = (command, line) => {
    if (!canRead) {
      return;
    }
    const tokens = String(command).split(/\s+/);
    for (const raw of tokens) {
      const token = raw.replace(/^['"`]+|['"`]+$/g, '').replace(/[,;]+$/, '');
      if (token === '' || token.startsWith('-') || token.startsWith('@')) {
        continue;
      }
      if (/^[a-z][a-z0-9+.-]*:\/\//i.test(token) || /^res:\/\//i.test(token)) {
        continue;
      }
      if (/^[A-Za-z]:[\\/]/.test(token) || token.startsWith('/') || token.includes('*') || token.includes('?')) {
        continue;
      }
      const path = token.replace(/\\/g, '/').replace(/^\.\//, '');
      const extension = SCRIPT_EXTENSION.test(path);
      if (!extension && tokens.some((entry) => /^(?:npm|npx|pnpm|yarn)$/i.test(entry.trim()))) {
        // An npm/npx package argument (no script extension, no explicit path) is not a repo file.
        if (!token.startsWith('.')) {
          continue;
        }
      }
      if (!path.includes('/') && !extension) {
        continue;
      }
      const exists = tree.exists(path)
        && !(typeof tree.isDir === 'function' && tree.isDir(path));
      if (exists) {
        continue;
      }
      const key = `INTENT_CHECK_CMD_FILE_MISSING\u0000${line}\u0000${path}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      findings.push(makeFinding(
        'INTENT_CHECK_CMD_FILE_MISSING',
        file,
        line,
        `acceptance criterion names a cmd: check whose script file does not exist: ${path} (the script must exist before approval)`,
      ));
    }
  };

  const push = (code, line, message) => {
    const key = `${code}\u0000${line}`;
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    findings.push(makeFinding(code, file, line, message));
  };

  // A missing check file or fragment is critical in every phase and mode, so authoring check and
  // finalize never accept a proof close would reject. The legacy file-only check form
  // (INTENT_CHECK_UNNAMED) stays an authoring warning but finalize and close block it.
  const pushChecked = (code, line, message) => {
    const key = `${code}\u0000${line}`;
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    const warningOnly = code === 'INTENT_CHECK_UNNAMED' && phase !== 'close' && phase !== 'gate';
    findings.push({ ...makeFinding(code, file, line, message), severity: warningOnly ? 'warn' : 'critical' });
  };

  const pushProof = (line, message) => {
    const key = `PROOF_REF_UNRESOLVED\u0000${line}`;
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    findings.push(proofFinding(file, line, message, phase));
  };

  if (input.text === null || input.text === undefined) {
    push('INTENT_MISSING', null, 'intent.md is missing');
    return findings;
  }

  const text = asText(input.text);
  if (text.trim() === '') {
    push('INTENT_MISSING', null, 'intent.md is empty');
    return findings;
  }

  const { requirements, headings } = parseRequirements(text);
  const criteriaById = criteriaMapFrom(requirements);

  if (headings.scope === null) {
    push('INTENT_NO_SCOPE', null, 'intent.md has no "## Scope" section');
  }
  if (headings.nonGoals === null) {
    push('INTENT_NO_NON_GOALS', null, 'intent.md has no "## Non-Goals" section');
  }
  if (requirements.length === 0) {
    push('INTENT_NONE_FOUND', null, 'no "### Requirement <N>: <title>" heading');
  }

  for (const requirement of requirements) {
    if (requirement.criteria.length === 0) {
      push(
        'INTENT_NO_AC',
        requirement.line,
        `requirement ${requirement.number} has no numbered acceptance criterion`,
      );
    }
    for (const criterion of requirement.criteria) {
      if (criterion.checkRef === null) {
        // An observable is the second proof form: it names a behaviour the reviewer confirms, so it
        // needs no file and no fragment. It is read from the criterion's own block for the same reason
        // the check is: a wrapped criterion may carry it on its continuation line.
        if (observableReference(criterion.block) !== null) {
          continue;
        }
        push(
          'INTENT_AC_UNTESTABLE',
          criterion.line,
          'acceptance criterion names no proof; write (check: path > text), (check: cmd: command) or (observable: text)',
        );
        continue;
      }
      const target = parseCheckTarget(criterion.checkRef);
      // A bare criterion id points at another criterion's proof, followed recursively with cycle
      // protection: a chain that never reaches a concrete test proof or an observable is unresolved.
      if (target.criterion !== undefined || target.criteria !== undefined) {
        const resolved = resolveCriterionTarget(target, { criteriaById, tree, tasks: deferTasks });
        if (!resolved.ok) {
          const ref = target.criteria !== undefined
            ? `criteria ${target.criteria.join(', ')}, which do not`
            : `criterion ${target.criterion}, which does not`;
          pushProof(
            criterion.line,
            `acceptance criterion references ${ref} resolve: ${resolved.reason}`,
          );
        }
        continue;
      }
      // A command check names a command to run and no file, so it has nothing for the file or the
      // fragment check to judge; a `cmd:` with no command is an unnamed check.
      if (target.command !== undefined) {
        if (target.command === '') {
          pushChecked(
            'INTENT_CHECK_UNNAMED',
            criterion.line,
            'acceptance criterion names a "cmd:" check with no command; write (check: cmd: command)',
          );
        } else if (requireProofs) {
          checkCommandFiles(target.command, criterion.line);
        }
        continue;
      }
      if (target.file === '' || target.test === null) {
        pushChecked(
          'INTENT_CHECK_UNNAMED',
          criterion.line,
          'acceptance criterion names a check without a test; write (check: path > text in the file) or (check: cmd: command)',
        );
        continue;
      }
      if (!canRead) {
        continue;
      }
      // An open task that declares this path will write the test named here, so both checks wait for
      // it; a path no open task declares is judged at once, file or fragment.
      if (deferredByOpenTask(target.file, deferTasks)) {
        continue;
      }
      const isFile = tree.exists(target.file)
        && !(typeof tree.isDir === 'function' && tree.isDir(target.file));
      if (!isFile) {
        pushChecked(
          'INTENT_CHECK_FILE_MISSING',
          criterion.line,
          `acceptance criterion names a check file that does not exist: ${target.file}`
            + `${requireProofs ? ' (the proof file must exist before approval)' : ''}`,
        );
        continue;
      }
      let text = null;
      try {
        text = tree.read(target.file);
      } catch {
        text = null;
      }
      // A plain, case-sensitive substring (raw, or with an escaped quote unescaped): the fragment
      // is text the file must contain, never a pattern and never a parsed test declaration.
      if (!fragmentInContent(text, target.test)) {
        pushChecked(
          'INTENT_CHECK_TEST_MISSING',
          criterion.line,
          `acceptance criterion names text "${target.test}" that ${target.file} does not contain`,
        );
      }
    }
  }

  const lines = splitLines(text);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].replace(/\r$/, '');
    const lineNumber = index + 1;

    const marker = findPlaceholder(line);
    if (marker !== null) {
      push('INTENT_PLACEHOLDER', lineNumber, `unresolved placeholder marker "${marker}"`);
    }

    if (!/\d/.test(line)) {
      const term = findVagueTerm(line);
      if (term !== null) {
        push('INTENT_VAGUE_TERM', lineNumber, `vague term "${term}" with no number on this line`);
      }
    }
  }

  // The boundary tables and the error codes a criterion names: the requirement blocks are cut on the
  // same heading rule the requirement parser uses, and the contract facts come from the specification's
  // contracts when the caller measured them.
  const hasContracts = Array.isArray(input.contracts) && input.contracts.length > 0;
  const contractFacts = hasContracts ? contractInfo(input.contracts) : null;
  const allLines = splitLines(text);
  const blocks = requirements.map((requirement) => {
    const start = requirement.line - 1;
    let end = allLines.length;
    for (let index = start + 1; index < allLines.length; index += 1) {
      if (/^#{2,3}[ \t]/.test(allLines[index].replace(/\r$/, ''))) {
        end = index;
        break;
      }
    }
    const blockLines = [];
    for (let index = start; index < end; index += 1) {
      blockLines.push({ line: index + 1, text: allLines[index].replace(/\r$/, '') });
    }
    return {
      id: requirement.number,
      line: requirement.line,
      lines: blockLines,
      criteria: requirement.criteria.map((criterion) => ({ line: criterion.line, text: criterion.block })),
    };
  });
  const criteria = blocks.flatMap((block) => block.criteria);
  const criterionIds = requirements.flatMap((requirement) => requirement.criteria
    .map((criterion) => {
      const match = /^\s*(\d+)\./.exec(criterion.text);
      return match === null ? null : `${requirement.number}.${match[1]}`;
    })
    .filter((id) => id !== null));
  findings.push(...checkBoundaries({
    blocks,
    file,
    contracts: contractFacts,
    tree,
    tasks: deferTasks,
    phase,
    criteriaById,
  }));
  findings.push(...checkEdgeMatrix({ blocks, file, tree, tasks: deferTasks, phase, criteriaById }));
  findings.push(...checkSourceClauses({ text, file, criterionIds, grill }));
  findings.push(...checkCriterionCodes({
    criteria,
    file,
    contracts: hasContracts ? contractFacts : null,
  }));
  findings.push(...checkContractErrorCodes({
    criteria,
    file,
    contracts: hasContracts ? contractFacts : null,
    line: requirements.length > 0 ? requirements[0].line : null,
  }));

  findings.sort(compareFindings);
  return findings;
}
