// Fake `author` role adapter for the flow end-to-end tests.
//
// Environment switches:
//   FLOW_AUTHOR_VERIFY=red   write tasks.md whose `_Verify:` command fails at the base commit
//   FLOW_AUTHOR_RESIDUE=1    leave an untracked file outside the specification directory
// Writes complete heavy-stage artifacts inside `specs/<slug>/`, then the author result JSON to
// SPECLEVEL_RESULT. Reads SPECLEVEL_SPEC, SPECLEVEL_ROLE, SPECLEVEL_ATTEMPT, SPECLEVEL_BASE,
// SPECLEVEL_SESSION and SPECLEVEL_PROMPT_FILE; `argv[2]` is the resumed session id.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

if (!process.env.SPECLEVEL_ROLE) process.exit(0);

const root = process.cwd();
const slug = process.env.SPECLEVEL_SPEC;
const specDir = path.join(root, 'specs', slug);
const verifyCommand = process.env.FLOW_AUTHOR_VERIFY === 'red'
  ? 'node -e process.exit(1)'
  : 'node -e process.exit(0)';

function write(relative, text) {
  const full = path.join(specDir, ...relative.split('/'));
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text, 'utf8');
}

function existingFrontmatter() {
  const file = path.join(specDir, 'intent.md');
  if (!existsSync(file)) {
    return ['---', 'kind: heavy', 'status: draft', 'updated: 2026-12-16', 'revision: 1', '---', ''].join('\n');
  }
  const text = readFileSync(file, 'utf8');
  const match = /^---\r?\n[\s\S]*?\r?\n---\r?\n/.exec(text);
  return match === null
    ? ['---', 'kind: heavy', 'status: draft', 'updated: 2026-12-16', 'revision: 1', '---', ''].join('\n')
    : match[0];
}

const INTENT_BODY = [
  `# Intent: ${slug}`,
  '',
  '## Scope',
  '',
  'One visible behaviour behind one command.',
  '',
  '## Non-Goals',
  '',
  'Nothing beyond that behaviour.',
  '',
  '### Requirement 1: A visible answer',
  '',
  '#### Acceptance Criteria',
  '',
  '1. WHEN the command runs THE TOOL SHALL print the answer (check: test/demo.test.js > the answer).',
  '2. IF the input is empty THEN THE TOOL SHALL print E_EMPTY (check: test/demo.test.js > E_EMPTY).',
  '',
  '#### Boundaries',
  '',
  '| input | normalize | refusals (in order) | after |',
  '| --- | --- | --- | --- |',
  '| input | trim | E_EMPTY | unchanged |',
  '',
].join('\n');

const ARCHITECTURE = [
  `# Architecture: ${slug}`,
  '',
  '## Components',
  '',
  'One command module.',
  '',
  '## Data Model',
  '',
  'No stored data.',
  '',
  '## Error Model',
  '',
  'One error code.',
  '',
  '## CLI Surface',
  '',
  'One command.',
  '',
  '## Verification',
  '',
  'The task verify command proves the answer.',
  '',
  '## Testing',
  '',
  'The demo test.',
  '',
  'The command is specified in `contracts/core.md`.',
  '',
].join('\n');

const GRILL = [
  `# Grill: ${slug}`,
  '',
  '### Q1. What is printed?',
  '',
  '**Answer.** The answer line.',
  '**Change.** Requirement 1 names the one line.',
  '',
  '### Q2. What happens on empty input?',
  '',
  '**Answer.** The empty-input code is printed.',
  '**Change.** Requirement 1 gained the error code.',
  '',
  '### Q3. Where does the contract live?',
  '',
  '**Answer.** The contract lives under the contracts directory.',
  '**Change.** The architecture names `contracts/core.md`.',
  '',
].join('\n');

const CONTRACT = [
  '# Contract: core',
  '',
  '## Interface',
  '',
  'One command that prints an answer.',
  '',
  '## Inputs',
  '',
  '| Input | Type | Meaning |',
  '| --- | --- | --- |',
  '| `input` | string | The text to answer |',
  '',
  '## Outputs',
  '',
  'The answer as one line.',
  '',
  '## Errors',
  '',
  '| Code | Condition |',
  '| --- | --- |',
  '| `E_EMPTY` | The input is empty |',
  '',
].join('\n');

const TASKS = [
  `# Tasks: ${slug}`,
  '',
  '- [ ] 1. Print the answer',
  '  - Files: `src/demo.js`',
  '  - Outputs: `src/demo.js`',
  '  - Inputs: none',
  '  - The command prints the answer or the empty-input error.',
  '  - _Type: backend_',
  '  - _Requirements: 1.1, 1.2_',
  '  - _Tests: yes_',
  `  - _Verify: \`${verifyCommand}\`_`,
  '',
  '## Task Dependency Graph',
  '',
  '```json',
  '{"waves":[{"id":0,"tasks":["1"]}]}',
  '```',
  '',
  '## Constitution Check',
  '',
  '- 1. pass',
  '- 2. pass',
  '- 3. pass',
  '- 4. pass',
  '- 5. pass',
  '',
].join('\n');

write('intent.md', `${existingFrontmatter()}${INTENT_BODY}`);
write('architecture.md', ARCHITECTURE);
write('grill.md', GRILL);
write('contracts/core.md', CONTRACT);
write('tasks.md', TASKS);

if (process.env.FLOW_AUTHOR_RESIDUE === '1') {
  writeFileSync(path.join(root, 'author-residue.tmp'), 'residue\n', 'utf8');
}

mkdirSync(path.dirname(process.env.SPECLEVEL_RESULT), { recursive: true });
writeFileSync(process.env.SPECLEVEL_RESULT, JSON.stringify({
  session: 'ses_author',
  summary: 'wrote the heavy specification artifacts',
}), 'utf8');
