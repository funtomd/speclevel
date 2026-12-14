// `principles.md` checker: the rule grammar and the six mechanical checks.
//
// Pure by contract: text in, findings out, and the repository read only through the Tree port. The
// one file read outside that port is the register template the package ships (`assets/templates/`),
// which no project copy can stand in for: it is what tells an untouched register from a filled one.
// The forbidden-name list is data in the principles contract and is read from it
// on every call; no name is typed in this module (see
// specs/speclevel-mvp/contracts/principles.md, "### Forbidden names, as data").

import { readFileSync } from 'node:fs';

import { makeFinding } from '../findings.js';
import { ARTIFACTS, isSpecDir, normalizeSpecsDir } from './discover.js';
import { parseErrorRows } from './contracts.js';
import { parseQuestions } from './grill.js';
import { stateOrdinal } from './lifecycle.js';

// The closed registry of mechanical check ids, in contract order. Every entry
// has a runner in MECHANICAL_RUNNERS; a `Check: mechanical <id>` line naming
// anything else is PRINCIPLE_UNKNOWN_CHECK.
export const MECHANICAL_CHECKS = Object.freeze([
  'no-dependencies',
  'no-provenance',
  'grilled-log',
  'error-conditions',
  'spec-root',
  'language-boundaries',
]);

// The closed list of forbidden names lives in the contract, not here: this
// constant names its source and the heading that owns the fenced block, and
// `readForbiddenNames` turns that block into the actual list at call time.
export const FORBIDDEN_NAMES = Object.freeze({
  file: 'contracts/principles.md',
  heading: '### Forbidden names, as data',
});

const MIN_RULES = 5;
const MAX_RULES = 9;

// A rule line: `<n>. **<title>** (light) — <statement>`. The shipped register writes an em dash
// between the title and the statement, but a hyphen or a double hyphen is the same separator:
// PowerShell and a plain keyboard write those, exactly as a review round heading reads them.
// Requiring the em dash made a correct register read as empty. `(light)` is optional and marks a rule
// the light lane must answer; a rule without it is heavy-only.
const RULE_LINE = /^(\d+)\. \*\*(.+?)\*\*( \(light\))?\s*(?:\u2014|-{1,2})\s+(.*)$/;
// A `Check:` line inside a rule block.
const CHECK_LINE = /^\s*Check:(.*)$/;
// The optional third line of a rule: `Scope: <glob>[, <glob>...]`, the paths the rule applies to.
// A rule without one is project-wide.
const SCOPE_LINE = /^\s*Scope:(.*)$/;
const MECHANICAL_CHECK = /^mechanical(?:\s+(\S.*))?$/;
const REVIEW_CHECK = /^review(?:\s+(\S.*))?$/;
const FENCED_BLOCK = /```[a-zA-Z]*\r?\n([\s\S]*?)\r?\n```/;
// The plan's `## Constitution Check`: one `- <n>. pass`, `- <n>. pass: <why>` or
// `- <n>. waived: <reason>` line per rule.
const CONSTITUTION_HEADING = /^##\s+Constitution Check\s*$/;
const CONSTITUTION_ENTRY = /^\s*-\s*(\d+)\.\s+(.*)$/;
const H2 = /^##(?:\s|$)/;
const WAIVED = /^waived\s*:\s*(.*)$/;
// A rule may be answered `pass` alone or `pass: <why>`; the reason is optional, the answer is not.
const PASSED = /^pass\s*:\s*(.*)$/;
// An unfilled slot the shipped templates leave for the author: an angle-bracket placeholder such as
// `<state this project's dependency rule>`. A statement or a waived reason that still holds one is
// the template text, not an answer.
const TEMPLATE_PLACEHOLDER = /<[^<>\n]+>/;

// The register `speclevel init` copies into a project, read from the package itself and once, like
// the version: an untouched register is recognised by holding the shipped statements, and a project's
// own copy is never the comparison. A package without the asset compares nothing.
const SHIPPED_TEMPLATE_URL = new URL('../../assets/templates/principles.md', import.meta.url);
let shippedStatements;

function shippedTemplateStatements() {
  if (shippedStatements === undefined) {
    try {
      shippedStatements = readRules(readFileSync(SHIPPED_TEMPLATE_URL, 'utf8')).map((rule) => rule.statement);
    } catch {
      shippedStatements = [];
    }
  }
  return shippedStatements;
}

const CYRILLIC = /[\u0400-\u04FF]/;
// A localised artefact: the Russian README beside the English one, and the
// Russian original of every wish beside its English version in `docs/`
// (`docs/*.ru.md`). Every other file is English.
const LANGUAGE_EXEMPT_NAME = 'README.ru.md';
const DOCS_RU_ORIGINAL = /^docs\/[^/]+\.ru\.md$/;
// Configuration directories that sit outside the roots without holding a
// specification: agent instruction files, skills, agent profiles. A file under
// one of these prefixes is never a specification artifact, whatever its name —
// `contracts/spec-format.md` says such a directory "may hold agent
// configuration ... and never a specification". The bundled template set is one of
// the roots above; it is named here too so the asset predicate answers for it.
const AGENT_ASSET_PREFIXES = Object.freeze([
  '.opencode/agents',
  '.opencode/skills',
  '.claude/agents',
  '.claude/skills',
  '.codex/agents',
  '.codex/skills',
  'assets/agents',
  'assets/skills',
  'assets/templates',
]);
// The test fixture tree: its Markdown files are inputs to a command test rather
// than specifications of the project, and a deliberately malformed contract in
// it is the data such a test waits for. `location.js` records the same intent in
// its `ALLOWED_PREFIXES`; rules 6 and 7 honour it here, and no other check does.
const FIXTURE_PREFIXES = Object.freeze(['test/fixtures']);
// `.git` is version control metadata, and the other three are generated trees;
// none of them holds a tracked source file.
const SKIPPED_DIRS = new Set(['.git', 'node_modules', 'dist', 'build']);

function asText(value) {
  if (value === null || value === undefined) {
    return '';
  }
  return typeof value === 'string' ? value : String(value);
}

function join(dir, name) {
  return dir === '' ? name : `${dir}/${name}`;
}

function tailName(path) {
  const cut = path.lastIndexOf('/');
  return cut === -1 ? path : path.slice(cut + 1);
}

function readText(tree, path) {
  let text;
  try {
    text = tree.read(path);
  } catch {
    return null;
  }
  if (typeof text !== 'string' || text.includes('\u0000')) {
    return null;
  }
  return text;
}

function fileExists(tree, path) {
  return tree.exists(path) && !tree.isDir(path);
}

// Another tool's own workspace. An agent directory holds its configuration and, often, its own
// specifications — `.opencode/specs/**`, `.kiro/specs/**`, `.claude/` — and none of that is a
// specification of this project. The requirement that a run scans only the configured root names
// these trees, so every mechanical check stops at them rather than judging another tool's files.
const TOOL_ROOT_PREFIXES = Object.freeze(['.opencode', '.kiro', '.claude', '.codex']);

// A directory a mechanical check never enters: the generated trees above, and another tool's
// workspace.
function foreignDir(path) {
  return SKIPPED_DIRS.has(tailName(path)) || underPrefixes(path, TOOL_ROOT_PREFIXES);
}

function walkFiles(tree, dir = '') {
  const files = [];
  for (const name of tree.list(dir)) {
    const path = join(dir, name);
    if (tree.isDir(path)) {
      if (!foreignDir(path)) {
        files.push(...walkFiles(tree, path));
      }
    } else {
      files.push(path);
    }
  }
  return files;
}

function walkDirs(tree, dir = '') {
  const dirs = [dir];
  for (const name of tree.list(dir)) {
    const path = join(dir, name);
    if (foreignDir(path)) {
      continue;
    }
    if (tree.isDir(path)) {
      dirs.push(...walkDirs(tree, path));
    }
  }
  return dirs;
}

function lineAt(text, index) {
  let line = 1;
  for (let position = 0; position < index; position += 1) {
    if (text[position] === '\n') {
      line += 1;
    }
  }
  return line;
}

/**
 * The closed list of forbidden names, read from the principles contract.
 *
 * The names are the non-empty lines of the first fenced block under the
 * `### Forbidden names, as data` heading. A contract without the heading or the
 * block carries no list, and the caller has nothing to scan against.
 */
export function readForbiddenNames(contractText) {
  const text = asText(contractText);
  const headingAt = text.indexOf(FORBIDDEN_NAMES.heading);
  if (headingAt === -1) {
    return [];
  }
  const afterHeading = text.slice(headingAt + FORBIDDEN_NAMES.heading.length);
  const block = FENCED_BLOCK.exec(afterHeading);
  if (block === null) {
    return [];
  }
  return block[1]
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

// The contract file that owns the list: at the project root when one exists,
// otherwise the first specification that carries contracts/principles.md.
function locateContract(tree, specsDir) {
  const candidates = [];
  if (fileExists(tree, FORBIDDEN_NAMES.file)) {
    candidates.push(FORBIDDEN_NAMES.file);
  }
  for (const name of tree.list(specsDir)) {
    const dir = join(specsDir, name);
    if (!tree.isDir(dir)) {
      continue;
    }
    const file = join(dir, FORBIDDEN_NAMES.file);
    if (fileExists(tree, file)) {
      candidates.push(file);
    }
  }
  return candidates.length === 0 ? null : candidates[0];
}

function parseCheck(raw) {
  const value = raw.trim();
  const mechanical = MECHANICAL_CHECK.exec(value);
  if (mechanical !== null) {
    return { kind: 'mechanical', value: (mechanical[1] ?? '').trim() };
  }
  const review = REVIEW_CHECK.exec(value);
  if (review !== null) {
    return { kind: 'review', value: (review[1] ?? '').trim() };
  }
  return { kind: 'unknown', value };
}

// A rule line plus every line up to the next rule, with the statement (which may
// wrap) joined into one string and the Check line located. `extraChecks` holds
// the lines of a second and later Check line, because the grammar allows exactly
// one per block.
function toInternalRule(block) {
  let statement = block.head.trim();
  let open = true;
  let checkLine = null;
  let check = null;
  let scopeLine = null;
  let scopeGlobs = null;
  const extraChecks = [];

  for (const entry of block.body) {
    const rawScope = SCOPE_LINE.exec(entry.text);
    if (rawScope !== null) {
      if (scopeLine === null) {
        scopeLine = entry.line;
        scopeGlobs = rawScope[1]
          .split(',')
          .map((glob) => glob.trim())
          .filter((glob) => glob !== '');
      }
      continue;
    }
    const rawCheck = CHECK_LINE.exec(entry.text);
    if (rawCheck !== null) {
      if (checkLine === null) {
        checkLine = entry.line;
        check = parseCheck(rawCheck[1]);
      } else {
        extraChecks.push(entry.line);
      }
      continue;
    }
    if (checkLine !== null || !open) {
      continue;
    }
    const line = entry.text.trim();
    if (line === '') {
      open = false;
      continue;
    }
    statement = statement === '' ? line : `${statement} ${line}`;
  }

  return {
    number: Number.parseInt(block.number, 10),
    title: block.title,
    light: block.light,
    statement,
    check,
    scope: scopeLine === null ? null : { globs: scopeGlobs, line: scopeLine },
    line: block.line,
    checkLine,
    extraChecks,
  };
}

function readRules(text) {
  const lines = asText(text).split(/\r?\n/);
  const blocks = [];
  let current = null;

  for (let index = 0; index < lines.length; index += 1) {
    const match = RULE_LINE.exec(lines[index]);
    if (match !== null) {
      current = {
        number: match[1],
        title: match[2].trim(),
        light: match[3] !== undefined,
        line: index + 1,
        head: match[4],
        body: [],
      };
      blocks.push(current);
      continue;
    }
    if (current !== null) {
      current.body.push({ line: index + 1, text: lines[index] });
    }
  }

  return blocks.map(toInternalRule);
}

/**
 * The numbered rules of `principles.md` and the check each one names.
 *
 * `statement` is the rule-line text after the em dash plus any wrapped lines,
 * joined with a space; it stops at a blank line or at the Check line. `check` is
 * `{ kind: 'mechanical'|'review', value }`, or null when the block carries no
 * Check line (or a line that names neither kind; the caller reports that).
 * `light` is true when the line marked the rule `(light)`, which the light lane
 * must answer. `scope` is the list of globs a `Scope:` line names, or null when
 * the rule has none (and is therefore project-wide); `scopeLine` is the 1-based
 * line that Scope: sits on, or null.
 */
export function parseRules(text) {
  return readRules(text).map((rule) => ({
    number: rule.number,
    title: rule.title,
    light: rule.light,
    statement: rule.statement,
    check:
      rule.check === null || rule.check.kind === 'unknown'
        ? null
        : { kind: rule.check.kind, value: rule.check.value },
    scope: rule.scope === null ? null : [...rule.scope.globs],
    scopeLine: rule.scope === null ? null : rule.scope.line,
    line: rule.line,
  }));
}

function checkNoDependencies(tree) {
  if (!fileExists(tree, 'package.json')) {
    return 'package.json is missing';
  }
  let manifest;
  try {
    manifest = JSON.parse(tree.read('package.json'));
  } catch {
    return 'package.json is not valid JSON';
  }
  if (manifest === null || typeof manifest !== 'object') {
    return 'package.json is not a JSON object';
  }
  const declared = ['dependencies', 'devDependencies'].filter((key) => key in manifest);
  if (declared.length === 0) {
    return null;
  }
  return `package.json declares ${declared.join(' and ')}`;
}

// A name matters only as a whole word bounded by whitespace, punctuation or a
// path separator; a letter, a digit or an underscore on either side makes it part
// of a longer token. `\b` cannot be used because it treats Cyrillic letters as
// non-word characters.
function wordPattern(name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'iu');
}

function checkNoProvenance(tree, specsDir) {
  const contract = locateContract(tree, specsDir);
  if (contract === null) {
    return null;
  }
  const contractText = readText(tree, contract);
  if (contractText === null) {
    return null;
  }
  const names = readForbiddenNames(contractText);
  if (names.length === 0) {
    return null;
  }
  const patterns = names.map((name) => ({ name, pattern: wordPattern(name) }));
  // The contract holds the names as data, and the packaging test asserts the
  // same list; both are excluded from the scan.
  const excluded = new Set([contract, 'test/packaging.test.js']);

  for (const file of walkFiles(tree)) {
    if (excluded.has(file)) {
      continue;
    }
    const source = readText(tree, file);
    if (source === null) {
      continue;
    }
    const lines = source.split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
      for (const entry of patterns) {
        if (entry.pattern.test(lines[index])) {
          return `${file}:${index + 1} names ${entry.name}`;
        }
      }
    }
  }
  return null;
}

function countAnswered(text) {
  return parseQuestions(text).filter((question) => question.answered).length;
}

function checkGrilledLog(tree, specsDir) {
  const specDirs = [];
  for (const name of tree.list(specsDir)) {
    if (name.startsWith('.') || name.startsWith('_')) {
      continue;
    }
    const dir = join(specsDir, name);
    if (tree.isDir(dir) && isSpecDir(tree, dir)) {
      specDirs.push(dir);
    }
  }

  if (specDirs.length === 0) {
    if (!fileExists(tree, 'grill.md')) {
      return 'grill.md does not exist';
    }
    const answered = countAnswered(asText(readText(tree, 'grill.md')));
    if (answered < 3) {
      return `grill.md answers ${answered} question(s), fewer than three`;
    }
    return null;
  }

  for (const dir of specDirs) {
    const file = `${dir}/grill.md`;
    if (!fileExists(tree, file)) {
      return `${file} does not exist`;
    }
    const answered = countAnswered(asText(readText(tree, file)));
    if (answered < 3) {
      return `${file} answers ${answered} question(s), fewer than three`;
    }
  }
  return null;
}

function contractFiles(tree) {
  const files = [];
  for (const dir of walkDirs(tree)) {
    if (dir === '' || tailName(dir) !== 'contracts' || isFixtureRoot(dir)) {
      continue;
    }
    for (const name of tree.list(dir)) {
      const file = join(dir, name);
      if (name.endsWith('.md') && !tree.isDir(file)) {
        files.push(file);
      }
    }
  }
  return files;
}

function checkErrorConditions(tree) {
  for (const file of contractFiles(tree)) {
    const text = readText(tree, file);
    if (text === null) {
      continue;
    }
    for (const row of parseErrorRows(text)) {
      const condition = row.condition;
      if (condition !== null && condition.trim() !== '') {
        continue;
      }
      const code = row.code === null ? null : row.code.replace(/^`+|`+$/g, '');
      const subject = code === null || code === '' ? 'a row' : `${code}`;
      return `${file}:${row.line} ${subject} states no condition`;
    }
  }
  return null;
}

function underPrefixes(dir, prefixes) {
  return prefixes.some((prefix) => dir === prefix || dir.startsWith(`${prefix}/`));
}

// Where a specification may legitimately live: the configured specification root,
// the worked example whose specification travels with its code, and the bundled
// template set `speclevel init` copies into `<specsDir>/_template/` (rule 7). The
// root is the project's own, so a project configured with `specs-v2` judges that
// directory exactly as the default `specs` is judged.
function allowedRoot(dir, specsDir) {
  return underPrefixes(dir, [specsDir, 'examples', 'assets/templates']);
}

// An agent asset or template directory: configuration and templates live here,
// never a specification.
function isAgentAssetRoot(dir) {
  return underPrefixes(dir, AGENT_ASSET_PREFIXES);
}

// A directory under the test fixture tree: its files are data for a command
// test, never a specification of this project.
function isFixtureRoot(dir) {
  return underPrefixes(dir, FIXTURE_PREFIXES);
}

// The artifact files directly inside `dir`, in ARTIFACTS order.
function artifactFiles(tree, dir) {
  return ARTIFACTS.filter((artifact) => fileExists(tree, join(dir, artifact)));
}

// Rule 7: a specification lives in the configured root or under the other two
// roots above — the worked example and the bundled template set. Everywhere else
// any of the five artifact names — a single one included, and one under any
// dot-directory that is not another tool's own workspace — and any non-empty
// `contracts/` directory is a finding.
// `discover.isSpecDir` is the one definition of "this directory holds a
// specification"; only the exempt prefix lists above may pass a directory by.
function checkSpecRoot(tree, specsDir) {
  for (const dir of walkDirs(tree)) {
    if (allowedRoot(dir, specsDir) || isAgentAssetRoot(dir) || isFixtureRoot(dir)) {
      continue;
    }
    if (!isSpecDir(tree, dir)) {
      continue;
    }
    const artifacts = artifactFiles(tree, dir);
    if (artifacts.length > 0) {
      const file = join(dir, artifacts[0]);
      return `${file} is a specification artifact outside ${specsDir}/ and examples/`;
    }
    return `${join(dir, 'contracts')}/ holds a specification contract outside ${specsDir}/ and examples/`;
  }
  return null;
}

function languageExempt(file) {
  return (
    file.startsWith('examples/') ||
    file === LANGUAGE_EXEMPT_NAME ||
    DOCS_RU_ORIGINAL.test(file)
  );
}

function checkLanguageBoundaries(tree) {
  for (const file of walkFiles(tree)) {
    if (languageExempt(file)) {
      continue;
    }
    const text = readText(tree, file);
    if (text === null) {
      continue;
    }
    const index = text.search(CYRILLIC);
    if (index !== -1) {
      return `${file}:${lineAt(text, index)} holds a character in U+0400-U+04FF`;
    }
  }
  return null;
}

// One runner per MECHANICAL_CHECKS entry. A runner returns null when the rule
// passes, or the reason of the violation, which becomes the finding's message.
const MECHANICAL_RUNNERS = Object.freeze({
  'no-dependencies': checkNoDependencies,
  'no-provenance': checkNoProvenance,
  'grilled-log': checkGrilledLog,
  'error-conditions': checkErrorConditions,
  'spec-root': checkSpecRoot,
  'language-boundaries': checkLanguageBoundaries,
});

function compareFindings(a, b) {
  if (a.file !== b.file) {
    return a.file < b.file ? -1 : 1;
  }
  const left = a.line === null || a.line === undefined ? null : a.line;
  const right = b.line === null || b.line === undefined ? null : b.line;
  if (left !== right) {
    if (left === null) {
      return -1;
    }
    if (right === null) {
      return 1;
    }
    return left - right;
  }
  if (a.code !== b.code) {
    return a.code < b.code ? -1 : 1;
  }
  return 0;
}

// Whether a register is still the one the package ships: every rule carries the shipped statement for
// its slot, so nothing has been replaced yet. A package without the asset compares nothing.
function isShippedTemplate(rules) {
  const statements = shippedTemplateStatements();
  return statements.length > 0
    && rules.length === statements.length
    && rules.every((rule, index) => rule.statement === statements[index]);
}

// Whether an untouched register is worth a word: one of the specifications the run judged is at
// `approved` or later, so the project's rules are being relied on. No status, or every status earlier
// than `approved`, means the register has nothing to say yet.
function registerMatters(statuses) {
  if (!Array.isArray(statuses)) {
    return false;
  }
  const approved = stateOrdinal('approved');
  return statuses.some((status) => {
    const ordinal = stateOrdinal(status);
    return ordinal !== null && ordinal >= approved;
  });
}

/**
 * Check one `principles.md` text and return its findings, sorted by file, then
 * line (null first), then code.
 *
 * `tree` is the Tree port. Without it only the grammar is validated; the six
 * mechanical checks need the repository and are skipped. `text` null or empty is
 * a single PRINCIPLES_MISSING finding: the other checks describe a file that
 * exists.
 *
 * `statuses` are the lifecycle states of the specifications this run judged. The register is a
 * project-level file, and its one register-level warning waits for approval: before a specification
 * reaches `approved` the project's own rules are not known yet, so an untouched register says nothing
 * a reader can act on. No status at all — a caller with no specification in hand — reports nothing
 * for the same reason. The per-rule placeholder findings are untouched by the state.
 */
export function checkPrinciples(options = {}) {
  const input = options !== null && typeof options === 'object' ? options : {};
  const file = typeof input.file === 'string' && input.file !== '' ? input.file : 'principles.md';
  const tree = input.tree ?? null;
  // The root the specification tree lives in: the mechanical checks that read the repository read
  // this one, so a project configured with `specs-v2` is judged exactly as one with `specs`.
  const specsDir = typeof input.specsDir === 'string' && input.specsDir !== ''
    ? normalizeSpecsDir(input.specsDir) || 'specs'
    : 'specs';
  const findings = [];

  const push = (code, line, message) => {
    findings.push(makeFinding(code, file, line, message));
  };

  if (input.text === null || input.text === undefined) {
    push('PRINCIPLES_MISSING', null, `${file} is missing`);
    return findings;
  }
  const text = asText(input.text);
  if (text.trim() === '') {
    push('PRINCIPLES_MISSING', null, `${file} is empty`);
    return findings;
  }

  const rules = readRules(text);
  if (rules.length < MIN_RULES || rules.length > MAX_RULES) {
    // A register whose every rule is an em dash away from matching is not an empty register: name the
    // grammar so the author fixes the separator instead of the count.
    const grammar = rules.length === 0
      ? '; a rule line reads `<n>. **<title>** \u2014 <statement>`, with an em dash, a hyphen or a double hyphen between the title and the statement'
      : '';
    push(
      'PRINCIPLE_COUNT',
      null,
      `${file} holds ${rules.length} rules, outside the ${MIN_RULES} to ${MAX_RULES} allowed${grammar}`,
    );
  }

  // The register `init` writes ships six filled defaults, so an untouched copy is the project's own
  // register, not an unfinished one: the warning belongs to a build whose shipped template still holds
  // an angle-bracket slot for the author to replace. A project that edits a rule keeps the per-rule
  // placeholder finding below exactly as it was, so a slot it writes itself is still a finding.
  const shippedTemplate = isShippedTemplate(rules);
  const shippedUnfilled = shippedTemplate
    && shippedTemplateStatements().some(
      (statement) => TEMPLATE_PLACEHOLDER.test(statement) || statement.includes('NEEDS CLARIFICATION'),
    );
  if (shippedUnfilled && registerMatters(input.statuses)) {
    push(
      'PRINCIPLE_TEMPLATE_UNFILLED',
      null,
      `${file} is still the shipped template; replace each rule's statement with this project's own`,
    );
  }

  for (const rule of rules) {
    const statementPlaceholder = /<[^<>\n]+>/.exec(rule.statement);
    // A register that is still the template names itself once, above; every other register keeps the
    // per-rule placeholder, so an edited slot can never hide behind the boilerplate around it. An
    // empty statement is the same defect at its far end: a rule with no sentence states nothing.
    if (!shippedTemplate && rule.statement.trim() === '') {
      push(
        'PRINCIPLE_PLACEHOLDER',
        rule.line,
        `principle ${rule.number} (${rule.title}) has no statement; write the one sentence this project keeps`,
      );
    } else if (!shippedTemplate && rule.statement.includes('NEEDS CLARIFICATION')) {
      push(
        'PRINCIPLE_PLACEHOLDER',
        rule.line,
        `principle ${rule.number} (${rule.title}) still holds the placeholder "NEEDS CLARIFICATION"`,
      );
    } else if (!shippedTemplate && statementPlaceholder !== null) {
      push(
        'PRINCIPLE_PLACEHOLDER',
        rule.line,
        `principle ${rule.number} (${rule.title}) still holds the template text "${statementPlaceholder[0]}"; replace it`,
      );
    }

    if (rule.check === null) {
      push(
        'PRINCIPLE_NO_CHECK',
        rule.line,
        `principle ${rule.number} (${rule.title}) has no Check: line`,
      );
      continue;
    }

    if (rule.check.kind === 'unknown') {
      push(
        'PRINCIPLE_UNKNOWN_CHECK',
        rule.checkLine,
        `principle ${rule.number} (${rule.title}) has a Check: line that names neither mechanical nor review`,
      );
      continue;
    }

    if (rule.check.kind === 'mechanical' && !MECHANICAL_CHECKS.includes(rule.check.value)) {
      push(
        'PRINCIPLE_UNKNOWN_CHECK',
        rule.checkLine,
        `principle ${rule.number} (${rule.title}) names unknown mechanical check "${rule.check.value}"`,
      );
      continue;
    }

    if (rule.check.kind === 'review' && rule.check.value === '') {
      push(
        'PRINCIPLE_UNKNOWN_CHECK',
        rule.checkLine,
        `principle ${rule.number} (${rule.title}) asks no review question`,
      );
      continue;
    }

    for (const extraLine of rule.extraChecks) {
      push(
        'PRINCIPLE_UNKNOWN_CHECK',
        extraLine,
        `principle ${rule.number} (${rule.title}) carries more than one Check: line`,
      );
    }

    if (tree === null || rule.check.kind !== 'mechanical') {
      continue;
    }

    const reason = MECHANICAL_RUNNERS[rule.check.value](tree, specsDir);
    if (reason !== null) {
      push(
        'PRINCIPLE_VIOLATED',
        rule.line,
        `principle ${rule.number} (${rule.title}) — ${rule.check.value} — ${reason}`,
      );
    }
  }

  findings.sort(compareFindings);
  return findings;
}

// The `## Constitution Check` section of a plan: the heading line and every `- <n>. ...` entry under
// it, up to the next level-two heading. A line that names no id is prose, not an answer.
function readConstitutionSection(text) {
  const lines = asText(text).split(/\r?\n/);
  let heading = -1;
  for (let index = 0; index < lines.length; index += 1) {
    if (CONSTITUTION_HEADING.test(lines[index].replace(/\r$/, ''))) {
      heading = index;
      break;
    }
  }
  if (heading === -1) {
    return null;
  }
  const entries = [];
  for (let index = heading + 1; index < lines.length; index += 1) {
    const line = lines[index].replace(/\r$/, '');
    if (H2.test(line)) {
      break;
    }
    const match = CONSTITUTION_ENTRY.exec(line);
    if (match === null) {
      continue;
    }
    const body = match[2].trim();
    const waived = WAIVED.exec(body);
    const passed = PASSED.exec(body);
    entries.push({
      number: match[1],
      line: index + 1,
      pass: body === 'pass' || (passed !== null && passed[1].trim() !== ''),
      waived: waived !== null,
      reason: waived === null ? '' : waived[1].trim(),
    });
  }
  return { line: heading + 1, entries };
}

/**
 * Check a plan's answer to the project's own rule register: `tasks.md` carries one
 * `- <n>. pass`, `- <n>. pass: <why>` or `- <n>. waived: <reason>` line per numbered rule of
 * `principles.md` the specification's lane requires.
 *
 * `lane` is the specification's own lane, `light` or `heavy` (the default). A light lane requires
 * the rules marked `(light)` in the register; a heavy lane requires all of them. An answer to a rule
 * the lane does not require is accepted and produces nothing.
 *
 * The section is demanded only when `principles.md` exists — a project without the file keeps its
 * current behaviour — and only when the plan itself exists. A missing section, a required rule the
 * section leaves out, an id `principles.md` does not define and a `waived` with no reason are
 * CONSTITUTION_UNANSWERED on `tasks.md`.
 */
export function checkConstitution(options = {}) {
  const input = options !== null && typeof options === 'object' ? options : {};
  const file = typeof input.file === 'string' && input.file !== '' ? input.file : 'tasks.md';
  const lane = input.lane === 'light' ? 'light' : 'heavy';
  const tasks = asText(input.tasks);
  const principles = input.principles;
  if (tasks.trim() === '' || principles === null || principles === undefined || asText(principles).trim() === '') {
    return [];
  }
  const rules = readRules(asText(principles));
  if (rules.length === 0) {
    return [];
  }
  const required = lane === 'light' ? rules.filter((rule) => rule.light) : rules;
  if (required.length === 0) {
    return [];
  }

  const findings = [];
  const section = readConstitutionSection(tasks);
  if (section === null) {
    findings.push(
      makeFinding('CONSTITUTION_UNANSWERED', file, null, 'tasks.md has no "## Constitution Check" section'),
    );
    return findings;
  }

  const known = new Set(rules.map((rule) => String(rule.number)));
  const answered = new Set();
  const entryFindings = [];
  let validAnswers = 0;
  for (const entry of section.entries) {
    if (!known.has(entry.number)) {
      entryFindings.push(
        makeFinding(
          'CONSTITUTION_UNANSWERED',
          file,
          entry.line,
          `Constitution Check answers rule ${entry.number}, which principles.md does not define`,
        ),
      );
      continue;
    }
    if (answered.has(entry.number)) {
      continue;
    }
    answered.add(entry.number);
    const templateWaiver = entry.waived && TEMPLATE_PLACEHOLDER.test(entry.reason);
    if (entry.pass || (entry.waived && entry.reason !== '' && !templateWaiver)) {
      validAnswers += 1;
      continue;
    }
    entryFindings.push(
      makeFinding(
        'CONSTITUTION_UNANSWERED',
        file,
        entry.line,
        templateWaiver
          ? `rule ${entry.number} is waived with the template text still in place; replace it`
          : entry.waived
            ? `rule ${entry.number} is waived without a reason`
            : `rule ${entry.number} is not answered with "pass" or "waived: <reason>"`,
      ),
    );
  }

  // A section nobody has written yet is one finding naming the block, not one line per rule.
  if (validAnswers === 0) {
    const ids = required.map((rule) => String(rule.number)).join(', ');
    return [
      makeFinding(
        'CONSTITUTION_UNANSWERED',
        file,
        section.line,
        `the Constitution Check section is not written yet; answer rules ${ids} with "pass" or "waived: <reason>"`,
      ),
    ];
  }

  findings.push(...entryFindings);
  for (const rule of required) {
    if (!answered.has(String(rule.number))) {
      findings.push(
        makeFinding(
          'CONSTITUTION_UNANSWERED',
          file,
          null,
          `rule ${rule.number} is not answered in the Constitution Check, which a ${lane} specification requires`,
        ),
      );
    }
  }

  findings.sort(compareFindings);
  return findings;
}

// One `Scope:` glob as a regular expression, or null when it is not a pattern this check can use.
// The grammar is the narrow one the template documents: `*` fills one path segment, `**` stands for
// zero or more whole segments, `?` is one character inside a segment. Anything else - an absolute
// path, a backslash, a doubled separator, `**` inside a segment - matches nothing instead of being
// guessed at, and the checker reports it as unusable.
function globPattern(glob) {
  const text = asText(glob).trim();
  if (text === '' || text.startsWith('/') || text.endsWith('/') || text.includes('\\') || text.includes('//')) {
    return null;
  }

  let source = '';
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (char === '*') {
      if (text[index + 1] !== '*') {
        source += '[^/]*';
        index += 1;
        continue;
      }
      if (source !== '' && !source.endsWith('/')) {
        return null;
      }
      if (text[index + 2] === '/') {
        // `**/`: zero or more whole segments.
        source += '(?:.*/)?';
        index += 3;
        continue;
      }
      if (index + 2 !== text.length) {
        return null;
      }
      // A trailing `/**`: the directory itself and everything under it.
      source = source === '' ? '.*' : `${source.slice(0, -1)}(?:/.*)?`;
      index = text.length;
      continue;
    }
    if (char === '?') {
      source += '[^/]';
      index += 1;
      continue;
    }
    source += char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    index += 1;
  }
  return new RegExp(`^${source}$`);
}

// The paths a plan's tasks name: every `Files:` and `Outputs:` entry of every block.
function taskPaths(tasks) {
  const list = tasks instanceof Map
    ? [...tasks.values()]
    : Array.isArray(tasks)
      ? tasks
      : [];
  const paths = [];
  for (const task of list) {
    if (task === null || typeof task !== 'object') {
      continue;
    }
    for (const group of [task.files, task.outputs]) {
      if (Array.isArray(group)) {
        paths.push(...group.filter((path) => typeof path === 'string' && path !== ''));
      }
    }
  }
  return paths;
}

/**
 * Judge every `Scope:` line of `principles.md` against the paths one specification's tasks name.
 *
 * A rule with no `Scope:` line is project-wide and never reports here. A rule whose globs match no
 * path of the specification says the author filtered the rule out of every task in this
 * specification, which is `PRINCIPLE_SCOPE_UNUSED` at the Scope: line; a glob the pattern grammar
 * cannot read is reported there too, because it matches nothing. The check runs only when the
 * specification has tasks, so a fresh skeleton reports nothing.
 *
 * `tasks` is the task set a plan parses to (a `Map` of number to task, or an array of tasks); only
 * each task's `files` and `outputs` are read.
 */
export function checkPrincipleScopes(options = {}) {
  const input = options !== null && typeof options === 'object' ? options : {};
  const file = typeof input.file === 'string' && input.file !== '' ? input.file : 'principles.md';
  const count = input.tasks instanceof Map
    ? input.tasks.size
    : Array.isArray(input.tasks)
      ? input.tasks.length
      : 0;
  if (count === 0) {
    return [];
  }

  const paths = taskPaths(input.tasks);
  const findings = [];
  for (const rule of readRules(asText(input.principles))) {
    if (rule.scope === null) {
      continue;
    }
    const subject = `principle ${rule.number} (${rule.title})`;
    const usable = [];
    for (const glob of rule.scope.globs) {
      const pattern = globPattern(glob);
      if (pattern === null) {
        findings.push(makeFinding(
          'PRINCIPLE_SCOPE_UNUSED',
          file,
          rule.scope.line,
          `${subject} has a Scope: glob "${glob}" that is not a usable pattern, so it matches no path`,
        ));
        continue;
      }
      usable.push(pattern);
    }
    if (usable.length === 0) {
      if (rule.scope.globs.length === 0) {
        findings.push(makeFinding(
          'PRINCIPLE_SCOPE_UNUSED',
          file,
          rule.scope.line,
          `${subject} has a Scope: line that names no glob, so it matches no path`,
        ));
      }
      continue;
    }
    if (usable.some((pattern) => paths.some((path) => pattern.test(path)))) {
      continue;
    }
    findings.push(makeFinding(
      'PRINCIPLE_SCOPE_UNUSED',
      file,
      rule.scope.line,
      `${subject} is scoped to ${rule.scope.globs.join(', ')}, which no path of this specification's tasks names`,
    ));
  }

  findings.sort(compareFindings);
  return findings;
}
