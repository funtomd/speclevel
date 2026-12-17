// `new` scaffolds a specification directory from the templates (Requirement 3, 8.3).
//
// The slug is validated before any target path is built, so a traversal attempt never reaches the
// filesystem. A template file comes from the project's `specs/_template/` when that copy exists and
// from the bundled set otherwise, file by file. Substitution is a single pass: only `{{name}}` and
// `{{date}}` are replaced, every other token is left exactly as written, and a `{{name}}` the
// substitution itself produces is not substituted again.
//
// `--kind` chooses the lane's skeleton: the light lane is the brief and its plan, the heavy lane is
// the base five, and `bug` is the light-lane brief already typed as a defect (type: bug) with its
// diagnosis block. An absent flag keeps the heavy scaffold and an unknown value is a usage error, so
// a typo can never write the wrong skeleton.
//
// `--source` records the request the specification is written from: the primary artifact's templates
// carry an empty `source:` field, and the flag fills it in the same call, verbatim. `--source-file`
// and `--source -` read the request from a file or stdin for text a shell would split (JSON with
// quotes, commas and parentheses), trimming trailing newlines; the one-line rule still applies.

import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { readConfig, resolveSpecsDir } from '../config.js';
import { wordsOf } from '../checker/brief.js';
import { CliError, EXIT_FINDINGS, EXIT_OK } from '../exit.js';
import { stripBom } from '../frontmatter.js';
import { isNonEmptyDir, readText, writeAtomic } from '../fs-utils.js';
import { laneFacts, laneVerdict } from '../lanes.js';
import { substitute, templateText } from '../templates.js';

export { substitute, templateText };

// The slug the CLI accepts, and the compiled form of the same pattern for an error message. It is
// exported because `raise`, `add` and `plan` resolve an existing specification by the same rule.
export const NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

// The four author-facing artifacts, in the order the scaffold writes them; every path is relative to
// a specification directory, so the project copy and the bundled copy resolve the same way. `new`
// writes no example contract: the contracts directory is created empty, because a specification whose
// work touches no interface has no contract and an empty directory is not a finding.
export const TEMPLATE_FILES = Object.freeze([
  'intent.md',
  'architecture.md',
  'tasks.md',
  'grill.md',
]);

// The kind values `--kind` takes. The light lane writes its brief and its plan — the brief is the
// description and `tasks.md` is the work, and a light unit with no plan is a change nobody can
// dispatch; `bug` is that light-lane pair with the brief typed as a defect; the heavy lane is the
// five below, and its intent template already carries `kind: heavy`, so the lane field reaches the
// file through the template with no extra rewrite.
export const KINDS = Object.freeze(['light', 'heavy', 'bug']);
export const LIGHT_TEMPLATE_FILES = Object.freeze(['brief.md', 'tasks.md']);
const DEFAULT_KIND = 'heavy';

// The primary artifact of each lane: the file whose frontmatter carries the lifecycle fields, and
// therefore the one `--source` writes the request into. `raise` reads the same table, so the two
// lanes never hold two copies of the artifact set.
export const PRIMARY_FILE = Object.freeze({ heavy: 'intent.md', light: 'brief.md', bug: 'brief.md' });

// A directory holds a specification artifact when one of these files or a non-empty `contracts/`
// or `amendments/` exists — the discovery rule of contracts/spec-format.md. `brief.md` is an
// artifact of the light lane, so a directory holding only a brief is a specification like any other.
const ARTIFACT_FILES = Object.freeze([
  'intent.md',
  'architecture.md',
  'tasks.md',
  'grill.md',
  'brief.md',
  'review.md',
  'deviations.md',
]);
const ARTIFACT_DIRS = Object.freeze(['contracts', 'amendments']);

function usage(description) {
  return new CliError('E_USAGE', description);
}

// `--json` and `--dir` are lifted by the command boundary; what remains here is the positional
// name plus this command's own `--specs-dir`, `--force` and `--kind`.
function parseArgs(argv) {
  const positionals = [];
  let specsDir;
  let force = false;
  let kind;
  let source;
  let sourceFile;
  let walk = false;
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--force') {
      force = true;
    } else if (token === '--walk') {
      walk = true;
    } else if (token === '--kind') {
      const value = argv[index + 1];
      if (value === undefined) {
        throw usage("missing value for '--kind'");
      }
      kind = value;
      index += 1;
    } else if (token.startsWith('--kind=')) {
      kind = token.slice('--kind='.length);
    } else if (token === '--source') {
      const value = argv[index + 1];
      if (value === undefined) {
        throw usage("missing value for '--source'");
      }
      source = value;
      index += 1;
    } else if (token.startsWith('--source=')) {
      source = token.slice('--source='.length);
    } else if (token === '--source-file') {
      const value = argv[index + 1];
      if (value === undefined) {
        throw usage("missing value for '--source-file'");
      }
      sourceFile = value;
      index += 1;
    } else if (token.startsWith('--source-file=')) {
      sourceFile = token.slice('--source-file='.length);
    } else if (token === '--specs-dir') {
      const value = argv[index + 1];
      if (value === undefined) {
        throw usage("missing value for '--specs-dir'");
      }
      specsDir = value;
      index += 1;
    } else if (token.startsWith('--specs-dir=')) {
      specsDir = token.slice('--specs-dir='.length);
    } else {
      positionals.push(token);
    }
  }
  return { positionals, specsDir, force, kind, source, sourceFile, walk };
}

// One request line from the flag that carried it: `--source <text>` as typed, `--source-file <path>`
// relative to the project root, or `-` from stdin. A file or stdin value has its trailing newlines
// trimmed; the one-line, non-empty rule applies to what is left, and the refusal names its source.
function resolveSource(flag, value, projectRoot) {
  const stdin = value === '-';
  const name = flag === '--source'
    ? (stdin ? '--source -' : '--source')
    : `--source-file "${value}"`;
  let text;
  if (flag === '--source' && !stdin) {
    text = value;
  } else if (stdin) {
    text = stripBom(readFileSync(0, 'utf8')).replace(/[\r\n]+$/, '');
  } else {
    const absolute = path.resolve(projectRoot, value);
    if (!existsSync(absolute)) {
      throw new CliError('E_NOT_FOUND', `--source-file "${value}" does not exist`);
    }
    text = readText(absolute).replace(/[\r\n]+$/, '');
  }
  if (text.trim() === '' || /[\r\n]/.test(text)) {
    throw usage(`${name} must carry the request on one line, non-empty`);
  }
  return text;
}

// Exactly one positional, and it is the slug. Missing or extra is a usage error, never a guess.
function pickName(positionals) {
  if (positionals.length === 0) {
    throw usage('missing <name>');
  }
  if (positionals.length > 1) {
    throw usage(`unexpected argument '${positionals[1]}'`);
  }
  return positionals[0];
}

function assertName(name) {
  if (!NAME_PATTERN.test(name)) {
    throw new CliError('E_BAD_NAME', `'${name}' must match ${NAME_PATTERN.source}`);
  }
}

// A directory holds a specification artifact when one of the artifact files or a non-empty
// `contracts/` or `amendments/` exists — the discovery rule of contracts/spec-format.md. Exported
// for the same reason as `NAME_PATTERN`: one definition of "this is a specification".
export function holdsArtifact(target) {
  if (ARTIFACT_FILES.some((file) => existsSync(path.join(target, file)))) {
    return true;
  }
  return ARTIFACT_DIRS.some((directory) => isNonEmptyDir(path.join(target, directory)));
}

// `--source` fills the `source:` line the primary artifact's frontmatter carries, and adds the line
// under the opening `---` of a template that predates the field. The value is written after every
// token is substituted, so a request holding `{{name}}` is recorded as it was typed. The frontmatter
// grammar is one `key: value` per line, so a value that could break the line is refused by the
// command rather than silently truncated.
function withSource(text, source) {
  if (source === undefined) {
    return text;
  }
  const value = `source: ${source}`;
  if (/^source:.*$/m.test(text)) {
    return text.replace(/^source:.*$/m, () => value);
  }
  return text.replace(/^---(\r?\n)/, (opening, eol) => `${opening}${value}${eol}`);
}

// `--walk` asks the human for every stage of the walk instead of `requirements` alone: the primary
// artifact's frontmatter carries `stages: walk`, the same field the stage command reads.
function withWalk(text, walk) {
  if (!walk) {
    return text;
  }
  const value = 'stages: walk';
  if (/^stages:.*$/m.test(text)) {
    return text.replace(/^stages:.*$/m, () => value);
  }
  return text.replace(/^---(\r?\n)/, (opening, eol) => `${opening}${value}${eol}`);
}

// The path a reader types: relative to the project root, always with `/` separators.
function display(file, projectRoot) {
  return path.relative(projectRoot, file).split(path.sep).join('/');
}

// The light lane answers only the rules the register marks `(light)`: the shipped register marks
// rules 1, 3 and 4, and the scaffold pre-answers exactly those three. The heavy lane keeps all six
// template lines.
const LIGHT_CONSTITUTION = Object.freeze([
  '- 1. pass: TODO evidence or N/A with reason',
  '- 3. pass: TODO evidence or N/A with reason',
  '- 4. pass: TODO evidence or N/A with reason',
]);

function withLightConstitution(text) {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => line.replace(/\r$/, '').trim() === '## Constitution Check');
  if (start === -1) {
    return text;
  }
  let end = start + 1;
  while (end < lines.length && !/^##[ \t]/.test(lines[end].replace(/\r$/, ''))) {
    end += 1;
  }
  const replacement = ['', ...LIGHT_CONSTITUTION];
  if (end < lines.length || text.endsWith('\n')) {
    replacement.push('');
  }
  lines.splice(start + 1, end - start - 1, ...replacement);
  return lines.join('\n');
}

// `--kind bug` writes the light-lane brief already typed as a defect, so no post-scaffold frontmatter
// edit is needed. The diagnosis block is already in the brief template.
function withBugType(text) {
  if (/^type:.*$/m.test(text)) {
    return text.replace(/^type:.*$/m, () => 'type: bug');
  }
  if (/^kind:.*$/m.test(text)) {
    return text.replace(/^(kind:.*)$/m, (line) => `${line}\ntype: bug`);
  }
  return text.replace(/^---(\r?\n)/, (opening, eol) => `${opening}type: bug${eol}`);
}

// The command a task verifies with: the project's own test script when package.json declares one,
// otherwise the built-in runner when a test directory exists. Deterministic, never invented.
function verifyCommand(projectRoot) {
  let manifest;
  try {
    manifest = JSON.parse(readText(path.join(projectRoot, 'package.json')));
  } catch {
    manifest = null;
  }
  const script = manifest !== null && typeof manifest === 'object'
    && manifest.scripts !== null && typeof manifest.scripts === 'object'
    ? manifest.scripts.test
    : undefined;
  if (typeof script === 'string' && script.trim() !== '') {
    return 'npm test';
  }
  return existsSync(path.join(projectRoot, 'test')) ? 'node --test' : 'npm test';
}

// Source Clauses rows: one per sentence of the request, using the checker's own sentence split, so a
// multi-sentence request never collapses to one row and never triggers SOURCE_CLAUSE_UNCOVERED on
// the first pass. Each row links to the criterion id the scaffold offers.
function sourceClauseRows(source) {
  const clauses = typeof source === 'string' && source.trim() !== ''
    ? source.replace(/\s+/g, ' ').trim().split(/[.!?]\s+/)
      .map((part) => part.trim().replace(/[.!?]+$/, '').trim())
      .filter((part) => part !== '')
    : [];
  if (clauses.length === 0) {
    return ['| TODO source clause | 1.1 |'];
  }
  return clauses.map((clause) => `| ${clause.replace(/\|/g, '\\|')} | 1.1 |`);
}

// A fill-ready block skeleton: the exact headings, tables, graph JSON and TODO placeholders of every
// artifact, prefixed with the facts new knows (source text, lane, verify command). The model fills
// TODOs instead of designing structure; the lane skills hold the grammar, worked examples and
// refactoring rules. No example fact enters the skeleton (no invented design), only the
// placeholders and the deterministic command.
function blockScaffold({ slug, kind, blocksPath, specPath, source, verify }) {
  const lane = kind === 'heavy' ? 'heavy' : 'light';
  const title = 't';
  const header = [
    kind === 'bug' ? '# Fill:' : `# Fill every TODO placeholder below:`,
    lane === 'heavy'
      ? `# heavy verify: ${verify}; source: ${source ?? 'TODO source'}`
      : `# verify: ${verify}; source: ${source ?? 'TODO source'}`,
    '# warn:ordinary exit 0 = finalize(no rewrite/re-check);quality warn = ONE targeted fix pass;critical=ONE fix turn;finalize logs warns',
    '(check: path/to/file.test.ts > test name); no backticks around the whole check value.',
    lane === 'heavy'
      ? '# terse (~1500 words target; 2200 advisory only, not enforced; no word counting, no trim edits); no source path or file:line in ## Behaviour/## Acceptance or requirement prose (PROSE_PATH critical); cite file:line only in Verification/Diagnosis/(check: ...)/Files-Outputs-Inputs-Modifies.'
      : 'terse (~500 words target; 600 advisory only, not enforced; no word counting, no trim edits); no source path or file:line in ## Behaviour/## Acceptance prose (PROSE_PATH critical); cite file:line only in Verification/Diagnosis/(check: ...)/Files-Outputs-Inputs-Modifies',
    lane === 'heavy'
      ? '# cells: every non-N/A cell carries (observable: ...) or (check: ...); n/a allowed; source sentence rows and contract E_ errors name criterion ids (1.1).'
      : 'every non-N/A cell carries (observable: ...) or (check: ...); n/a allowed',
    ...(lane === 'heavy'
      ? []
      : ['# ordering: all-done vs items.length, last-item transition (becomes empty / returns to zero / after the last item), blank submit, empty state.', '# reuse helpers; UI DOM+data-model, format; DOM bug']),
    '',
  ];
  const lines = [...header];
  if (lane === 'heavy') {
    lines.push(
      '@@intent',
      `# Intent: ${title}`,
      '',
      '## Source Clauses',
      '',
      '| clause | answer |',
      '| --- | --- |',
      ...sourceClauseRows(source),
      '',
      '## Scope',
      '',
      '- TODO scope',
      '',
      '## Non-Goals',
      '',
      '- TODO non-goal',
      '',
      '### Requirement 1: TODO observable outcome',
      '',
      '#### Acceptance Criteria',
      '',
      '1. WHEN TODO trigger THEN THE SYSTEM SHALL TODO observable result (check: `TODO file` > TODO name).',
      '2. WHEN TODO edge THEN THE SYSTEM SHALL TODO observable result (observable: TODO).',
      '',
      '<!-- Boundary: normalize none|trim|trim+lower|number|exact: <values>; after unchanged|resets <target>|keeps <target>|navigates <target>|defaults to <value>; NO colon after keyword; | blank submit | none | none | unchanged p.empty | -->',
      '| input | normalize | refusals (in order) | after |',
      '| --- | --- | --- | --- |',
      '| TODO input | trim | TODO refusal or none | unchanged |',
      '| TODO mixed-case input | trim+lower | none | keeps TODO state |',
      '',
      '| operation | empty | exhausted | position | repeat | interleave | failure |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      '| TODO operation | (observable: TODO) | n/a | n/a | n/a | n/a | (check: 1.1) |',
      '',
      '@@architecture',
      `# Architecture: ${title}`,
      '',
      '## Components',
      '',
      '- TODO component: TODO responsibility',
      '',
      '## Data Model',
      '',
      'TODO data model',
      '',
      '## Error Model',
      '',
      'none — ok (exit 0)',
      '',
      '## Verification',
      '',
      `- \`${verify}\` — TODO proves (merge)`,
      '',
      '## Seams',
      '',
      'none — TODO seam',
      '',
      '## Data Impact',
      '',
      'TODO impact',
      '',
      '## Testing',
      '',
      '- unit — TODO proves',
      '',
      '## Contracts',
      '',
      '`contracts/core.md`: TODO domain.',
      '',
      '@@contracts/core',
      '# Contract: TODO domain',
      '',
      '## Interface',
      '',
      'TODO signature and behaviour',
      '',
      '## Inputs',
      '',
      '- TODO input (string): TODO meaning',
      '',
      '## Outputs',
      '',
      '- TODO output (string): TODO meaning',
      '',
      '## Acceptance Matrix',
      '',
      '| category | concrete assertion/test | proof (observable/check) |',
      '| --- | --- | --- |',
      '| validation precedence | TODO conflict | (check: 1.1) |',
      '| failed operation | TODO state unchanged after refusal | (observable: TODO) |',
      '| invalid input | TODO blank, whitespace, case, padding, wrong type | (check: 1.2) |',
      '',
      '## Errors',
      '',
      '<!-- Errors: every E_ error row names its covering criterion id in Criterion (e.g. 1.1); no error keeps the none row. -->',
      '| Code | Condition | Order | Exit | Criterion |',
      '| --- | --- | --- | --- | --- |',
      '| none | ok | 0 | 0 | n/a |',
      '',
      '@@tasks',
      `# Tasks: ${title}`,
      '',
      '- [ ] 1. TODO title',
      '  - Files: `TODO src file`, `TODO file`',
      '  - Outputs: `TODO src file`, `TODO file`',
      '  - Inputs: none',
      '  - TODO observable result; covers acceptance matrix; test.',
      '  - _Type: backend_',
      '  - _Requirements: 1.1, 1.2_',
      '  - _Tests: yes_',
      `  - _Verify: \`${verify}\`_`,
      '',
      '## Task Dependency Graph',
      '',
      '```json',
      '{"waves":[{"id":0,"tasks":["1"],"dependsOn":[]}],"after":{}}',
      '```',
      '',
      '## Constitution Check',
      '',
      '- 1. pass: TODO evidence or N/A with reason',
      '- 2. pass: TODO evidence',
      '- 3. pass: TODO evidence',
      '- 4. pass: TODO evidence',
      '- 5. pass: TODO evidence',
      '- 6. pass: TODO evidence',
      '',
      '@@grill',
      `# Grill: ${title}`,
      '',
      '### Q1. TODO question?',
      '',
      '**Recommended.** TODO recommended answer.',
      '**Answer.** TODO owner answer.',
      '**Change.** Requirement 1 criterion 1.1.',
      '',
      '### Q2. TODO question?',
      '',
      '**Recommended.** TODO recommended answer.',
      '**Answer.** TODO owner answer.',
      '**Change.** Requirement 1 criterion 1.2.',
      '',
      '### Q3. TODO question?',
      '',
      '**Recommended.** TODO recommended answer.',
      '**Answer.** TODO owner answer.',
      '**Change.** contracts/core.md interface.',
      '',
    );
  } else {
    const diagnosis = kind === 'bug'
      ? [
        '## Diagnosis',
        '',
        `- Command: \`${verify}\` TODO failing test or entry point`,
        '- Exit: 1',
        '- Observed: file:line',
        '',
      ]
      : [];
    const acceptance = kind === 'bug'
      ? [
        '1. TODO bug -> TODO corrected (check: TODO file > TODO name)',
        '2. TODO duplicate input -> TODO corrected (check: 2).',
      ]
      : [
        '1. TODO trigger -> TODO observable result (check: `TODO file` > TODO name).',
        '2. TODO edge -> TODO observable result (observable: TODO).',
      ];
    const matrix = kind === 'bug'
      ? [
        '| category | concrete assertion/test | proof (observable/check) |',
        '| --- | --- | --- |',
        '| reported reproduction | TODO repro | (check: 1) |',
        '| boundary variants | TODO boundary;duplicate/independent | (check: 2) |',
        '| invalid input | TODO invalid; rejected/blank input leaves state unchanged | (observable: TODO) |',
        '| repeated or ordered transitions | TODO order; repeated toggles/counters | (observable: TODO) |',
      ]
      : [
        '| category | concrete assertion/test | proof (observable/check) |',
        '| --- | --- | --- |',
        '| validation precedence | TODO rule conflict result | (check: 1) |',
        '| invalid input | TODO blank, whitespace, case, padding or wrong type result | (check: 2) |',
        '| ordering and independence | TODO sibling, field and order stay unchanged; repeated toggle; set-same no-op | (observable: TODO) |',
      ];
    lines.push(
      '@@brief',
      `# Brief: ${title}`,
      '',
      'State: open',
      'Questions: none — TODO.',
      '',
      '## Behaviour',
      '',
      'TODO behaviour.',
      '',
      '## Acceptance',
      '',
      ...acceptance,
      '',
      '## Acceptance Matrix',
      '',
      ...matrix,
      '',
      '## Boundaries',
      '',
      '<!-- Boundary: normalize none|trim|trim+lower|number|exact: <values>; after unchanged|resets <target>|keeps <target>|navigates <target>|defaults to <value>; NO colon after keyword; | blank submit | none | none | unchanged p.empty | -->',
      '| input | normalize | refusals (in order) | after |',
      '| --- | --- | --- | --- |',
      '| TODO blank or padded input | trim | TODO refusal code or none | unchanged |',
      '| TODO mixed-case input | trim+lower | none | keeps TODO state |',
      '',
      '## Out of Scope',
      '',
      '- x',
      '',
      '## Verification',
      '',
      verify,
      '',
      ...diagnosis,
      '@@tasks',
      `# Tasks: ${title}`,
      '',
      '- [ ] 1. TODO title',
      '  - Files: `TODO src file`, `TODO file`',
      '  - Outputs: `TODO src file`, `TODO file`',
      '  - Inputs: none',
      '  - TODO result; covers acceptance matrix.',
      '  - _Type: backend_',
      '  - _Requirements: 1, 2_',
      '  - _Tests: yes_',
      '',
      '## Task Dependency Graph',
      '',
      '```json',
      '{"waves":[{"id":0,"tasks":["1"]}]}',
      '```',
      '',
      '## Constitution Check',
      '',
      '- 1. pass: TODO evidence or N/A with reason',
      '- 3. pass: TODO evidence',
      '- 4. pass: TODO evidence',
      '',
    );
  }
  // Light and bug scaffolds drop blank lines to stay under the 2560-byte cap; their tables are
  // always separated by headings, so markdown table parsing is unaffected.
  return lane === 'heavy' ? lines.join('\n') : lines.filter((line) => line !== '').join('\n');
}

function scaffold(target, projectRoot, slug, kind, source, specsDir, walk) {
  const date = new Date().toISOString().slice(0, 10);
  const lane = kind === 'heavy' ? 'heavy' : 'light';
  const files = lane === 'light' ? LIGHT_TEMPLATE_FILES : TEMPLATE_FILES;
  const primary = PRIMARY_FILE[kind];
  const actions = [];
  for (const relative of files) {
    const file = path.join(target, relative);
    const existed = existsSync(file);
    let written = substitute(templateText(projectRoot, relative, specsDir), slug, date);
    if (lane === 'light' && relative === 'tasks.md') {
      written = withLightConstitution(written);
    }
    let finalText = relative === primary ? withWalk(withSource(written, source), walk) : written;
    if (kind === 'bug' && relative === 'brief.md') {
      finalText = withBugType(finalText);
    }
    writeAtomic(file, finalText);
    actions.push({ path: display(file, projectRoot), status: existed ? 'replaced' : 'created' });
  }
  if (lane !== 'light') {
    // No example contract is written (it was red on arrival); the empty directory is the heavy
    // lane's, because a specification whose work touches no interface has no contract file.
    mkdirSync(path.join(target, 'contracts'), { recursive: true });
  }
  const blocksFile = path.join(target, 'blocks.txt');
  const blocksExisted = existsSync(blocksFile);
  writeAtomic(
    blocksFile,
    blockScaffold({
      slug,
      kind,
      lane,
      blocksPath: display(blocksFile, projectRoot),
      specPath: display(target, projectRoot),
      source,
      verify: verifyCommand(projectRoot),
    }),
  );
  actions.push({ path: display(blocksFile, projectRoot), status: blocksExisted ? 'replaced' : 'created' });
  return actions;
}

// The exact one-pass sequence: fill the scaffold TODOs once, author, check once, finalize once,
// stop. The skill carries the grammar and examples; this output is the whole loop.
function nextCommands(slug, target, projectRoot, kind) {
  const specPath = display(target, projectRoot);
  const blocksPath = display(path.join(target, 'blocks.txt'), projectRoot);
  return [
    `edit TODO placeholders in ${blocksPath}`,
    `speclevel author ${slug} --file ${blocksPath}`,
    `speclevel check ${specPath} --all`,
    `speclevel finalize ${slug} --agreed-by speclevel-review --reviewer speclevel-review --notes "autonomous clean round"`,
    '# after status approved: STOP; never run author/check/finalize/stage again',
  ];
}

function emit(command, actions, json, next) {
  if (json) {
    process.stdout.write(`${JSON.stringify({ event: 'result', command, actions, next })}\n`);
    return;
  }
  const lines = actions.map((action) => `${action.status} ${action.path}`);
  lines.push('next:', ...next.map((line) => `  ${line}`));
  process.stdout.write(`${lines.join('\n')}\n`);
}

export async function run(name, argv, globals) {
  const { positionals, specsDir, force, kind, source: sourceText, sourceFile, walk } = parseArgs(argv);
  // An unknown lane value is refused before a path is built, so a typo writes nothing.
  if (kind !== undefined && !KINDS.includes(kind)) {
    throw usage(`unknown --kind '${kind}'; expected ${KINDS.join(' or ')}`);
  }
  if (sourceText !== undefined && sourceFile !== undefined) {
    throw usage('--source and --source-file cannot be combined');
  }
  // The request is recorded on one frontmatter line, and the grammar is one `key: value` per line:
  // a value that would break the line is refused here, while the artifact is still unwritten.
  const directSource = sourceText === undefined || sourceText === '-'
    ? undefined
    : resolveSource('--source', sourceText, globals.dir);
  const slug = pickName(positionals);
  assertName(slug);

  const config = readConfig(globals.dir);
  const projectRoot = path.resolve(globals.dir);
  const resolvedSpecsDir = resolveSpecsDir({ flag: specsDir, config });
  const target = path.resolve(projectRoot, resolvedSpecsDir, slug);
  const source = sourceFile !== undefined
    ? resolveSource('--source-file', sourceFile, projectRoot)
    : (sourceText === undefined ? undefined : resolveSource('--source', sourceText, projectRoot));

  if (holdsArtifact(target) && !force) {
    const where = display(target, projectRoot);
    throw new CliError('E_SPEC_EXISTS', `${where} already holds a specification artifact; pass --force to overwrite`);
  }

  const requestedKind = kind ?? DEFAULT_KIND;
  const lane = requestedKind === 'heavy' ? 'heavy' : 'light';
  // Preflight the lane against the request's own words: a light or bug scaffold whose source fires a
  // heavy trigger is refused before any file is written, so the lane is corrected at scaffold time.
  if (lane === 'light' && source !== undefined) {
    const verdict = laneVerdict('light', laneFacts({ words: wordsOf(source) }));
    if (verdict.triggers.length > 0) {
      const ids = verdict.triggers.map((trigger) => trigger.id).join(', ');
      throw new CliError(
        'R_HEAVY_TRIGGER',
        `--kind ${requestedKind} is refused because the source fires a heavy trigger: ${ids} · run: speclevel new ${slug} --kind heavy`,
        EXIT_FINDINGS,
      );
    }
  }

  emit(
    name,
    scaffold(target, projectRoot, slug, requestedKind, source, resolvedSpecsDir, walk),
    globals.json,
    nextCommands(slug, target, projectRoot, requestedKind),
  );
  return EXIT_OK;
}
