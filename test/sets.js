// The binding table of specs/contract-binding/contracts/binding.md.
//
// Data only: the literal row ids and the rows keyed by them. No imports, no
// file reads, no logic — the table is readable by a person and bound by
// test/sets.test.js, which owns the extraction, the comparison and the verdicts.
//
// Every `anchor` is the raw cell text of this specification's table, wrapper
// and all, exactly as binding.md writes it; `readCell` in test/sets.test.js
// turns it into the literal the contract carries before it is searched for.

const DATA_FILES = 'specs/schema-profiles-explore/contracts/data-files.md';
const SPEC_FORMAT = 'specs/speclevel-mvp/contracts/spec-format.md';
const CLI = 'specs/speclevel-mvp/contracts/cli.md';
const INTENT = 'specs/speclevel-mvp/intent.md';
const BINDING = 'specs/contract-binding/contracts/binding.md';
const SETS = 'specs/set-unvalued/contracts/sets.md';

const OWNER = 'speclevel-mvp';
const SINCE = '2026-12-11';
const REPAIR = 'list the names as backticked tokens separated by commas';

export const ROW_IDS = Object.freeze([
  'only',
  'only-usage',
  'frame',
  'task-types',
  'task-tests',
  'only-cli',
  'only-criterion',
  'count-words',
  'set-nouns',
  'rows',
]);

export const BINDINGS = Object.freeze({
  only: Object.freeze({
    id: 'only',
    contract: DATA_FILES,
    anchor: '`` `SUBSET_ARTIFACTS` declares them ``',
    symbol: 'SUBSET_ARTIFACTS',
    module: '../src/checker/index.js',
  }),
  'only-usage': Object.freeze({
    id: 'only-usage',
    contract: DATA_FILES,
    anchor: '`is neither one of the`',
    symbol: 'SUBSET_ARTIFACTS',
    module: '../src/checker/index.js',
  }),
  frame: Object.freeze({
    id: 'frame',
    contract: DATA_FILES,
    anchor: '`constant in code`',
    symbol: 'FRAME',
    module: '../src/schema.js',
  }),
  'task-types': Object.freeze({
    id: 'task-types',
    contract: SPEC_FORMAT,
    anchor: '`` `_Type:` is one of ``',
    symbol: 'TASK_TYPES',
    module: '../src/markers.js',
  }),
  'task-tests': Object.freeze({
    id: 'task-tests',
    contract: SPEC_FORMAT,
    anchor: '`` `_Tests:` is one of ``',
    symbol: 'TASK_TESTS',
    module: '../src/markers.js',
  }),
  'only-cli': Object.freeze({
    id: 'only-cli',
    contract: CLI,
    anchor: '`\\| \\`--only\\` \\|`',
    symbol: 'SUBSET_ARTIFACTS',
    module: '../src/checker/index.js',
    skip: Object.freeze({
      owner: OWNER,
      since: SINCE,
      reason: `the flag table writes the members in one code span; the repair is to ${REPAIR}`,
    }),
  }),
  'only-criterion': Object.freeze({
    id: 'only-criterion',
    contract: INTENT,
    anchor: '`where the artifact is one of`',
    symbol: 'SUBSET_ARTIFACTS',
    module: '../src/checker/index.js',
    skip: Object.freeze({
      owner: OWNER,
      since: SINCE,
      reason: `criterion 32.2 stops at principles; the repair is to ${REPAIR}`,
    }),
  }),
  'count-words': Object.freeze({
    id: 'count-words',
    contract: SETS,
    anchor: '`\\| count \\|`',
    symbol: 'COUNT_WORDS',
    module: '../src/checker/prose.js',
  }),
  'set-nouns': Object.freeze({
    id: 'set-nouns',
    contract: SETS,
    anchor: '`\\| set noun \\|`',
    symbol: 'SET_NOUNS',
    module: '../src/checker/prose.js',
  }),
  rows: Object.freeze({
    id: 'rows',
    contract: BINDING,
    anchor: '`The row set, in the order the suite holds them:`',
    symbol: 'ROW_IDS',
    module: './sets.js',
  }),
});
