// The binding suite of specs/contract-binding/contracts/binding.md.
//
// It reads a contract, extracts the enumeration that follows a row's anchor,
// imports the array the row names and compares the two as ordered lists. The
// verdicts are the contract's own: a specification absent from the tree is a
// skip, a stale row is a skip with an owner, and a skip that would now pass is
// a failure naming the debt that must be removed.

import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { BINDINGS, ROW_IDS } from './sets.js';
import { SET_NOUNS } from '../src/checker/prose.js';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(TEST_DIR, '..');

// What separates a member from a longer word: the closure rule's boundary set.
const WORD_CHAR = /[A-Za-z0-9_.-]/;

// A gap that continues a run: whitespace plus a comma, the word `and`, or both.
const CONTINUES = /^\s*(?:,\s*(?:and\s*)?|and\s*)$/;

/**
 * Read a value out of a table cell.
 *
 * A single code span is markup; a two-backtick wrapper is markup around
 * literal backticks; one space inside either end of a wrapper is markup too;
 * `\|` and `` \` `` lose the backslash. Anything else is read as it stands.
 */
export function readCell(raw) {
  let value = null;
  if (raw.length > 4 && raw.startsWith('``') && raw.endsWith('``')) value = raw.slice(2, -2);
  else if (raw.length > 2 && raw.startsWith('`') && raw.endsWith('`')) value = raw.slice(1, -1);
  if (value !== null) {
    if (value.startsWith(' ')) value = value.slice(1);
    if (value.endsWith(' ')) value = value.slice(0, -1);
  } else {
    value = raw;
  }
  return value.replace(/\\([|`])/g, '$1');
}

/**
 * Whether the block carries every member of `members` as a whole word: the
 * characters on either side are not a letter, a digit, a hyphen, an underscore
 * or a dot. This is what ends the debt a skip records.
 */
export function carriesEvery(joined, members) {
  return members.every((member) => {
    for (let at = joined.indexOf(member); at !== -1; at = joined.indexOf(member, at + 1)) {
      const before = at === 0 ? '' : joined[at - 1];
      const after = joined[at + member.length] ?? '';
      if (!WORD_CHAR.test(before) && !WORD_CHAR.test(after)) return true;
    }
    return false;
  });
}

/** The contract's blocks: runs of non-blank lines, and every table row alone. */
function blocks(text) {
  const out = [];
  let current = [];
  for (const line of text.split('\n')) {
    if (line.trim() === '' || line.trimStart().startsWith('|')) {
      if (current.length) out.push(current);
      current = [];
      if (line.trim() !== '') out.push([line]);
      continue;
    }
    current.push(line);
  }
  if (current.length) out.push(current);
  return out;
}

/** Every line break and the indentation around it become one space. */
function joinBlock(lines) {
  return lines.map((line) => line.trim()).filter(Boolean).join(' ');
}

/** The joined block carrying the anchor, or null. */
function blockWith(text, anchor) {
  for (const lines of blocks(text)) {
    const joined = joinBlock(lines);
    if (joined.includes(anchor)) return joined;
  }
  return null;
}

/**
 * The backticked tokens of `text` that are one word and do not begin with a
 * hyphen. A backtick opens a token only when the next backtick follows it with
 * no whitespace between them; otherwise it belongs to no token and the walk
 * continues after it.
 */
function tokens(text) {
  const found = [];
  let at = 0;
  for (;;) {
    const open = text.indexOf('`', at);
    if (open === -1) return found;
    const close = text.indexOf('`', open + 1);
    if (close === -1) return found;
    const body = text.slice(open + 1, close);
    if (/\s/.test(body)) {
      at = open + 1;
      continue;
    }
    if (body !== '' && !body.startsWith('-')) found.push({ body, start: open, end: close + 1 });
    at = close + 1;
  }
}

/**
 * The contract's enumeration: the first run of two or more tokens after the
 * anchor that a comma or the word `and` continues. Null when there is none.
 */
function extractEnumeration(joined, anchor) {
  const cut = joined.indexOf(anchor);
  if (cut === -1) return null;
  const rest = joined.slice(cut + anchor.length);
  const found = tokens(rest);
  const runs = [];
  let run = [];
  found.forEach((token, index) => {
    const gap = rest.slice(index === 0 ? 0 : found[index - 1].end, token.start);
    if (run.length > 0 && !CONTINUES.test(gap)) {
      runs.push(run);
      run = [];
    }
    run.push(token.body);
  });
  if (run.length > 0) runs.push(run);
  return runs.find((members) => members.length >= 2) ?? null;
}

/** Ordered equality after each side is refused for duplicates. */
function compareLists(inContract, inCode) {
  const duplicated = (list) => new Set(list).size !== list.length;
  const ordered =
    inContract.length === inCode.length && inContract.every((value, i) => value === inCode[i]);
  return { ok: ordered && !duplicated(inContract) && !duplicated(inCode) };
}

/** The ids a table is missing and the ids it holds beyond the list. */
export function keyDrift(table, ids) {
  const keys = Object.keys(table);
  return {
    missing: ids.filter((id) => !keys.includes(id)),
    extra: keys.filter((id) => !ids.includes(id)),
  };
}

async function arrayOf(row) {
  const modulePath = path.isAbsolute(row.module) ? row.module : path.resolve(TEST_DIR, row.module);
  const loaded = await import(pathToFileURL(modulePath).href);
  return loaded[row.symbol] ?? [];
}

function fail(base, code, detail, extra = {}) {
  return { ...base, ok: false, code, message: `${code}: ${detail}`, ...extra };
}

/**
 * One row's verdict, in the contract's precedence: absent specification,
 * missing contract or anchor, a doubled anchor, then the row's skip conditions,
 * then no run, then the comparison.
 */
export async function verdict(row, root = ROOT) {
  const base = { id: row.id, contract: row.contract, symbol: row.symbol };
  // Rows carry the raw cell text; the cell-reading rules turn it into the literal.
  const anchor = readCell(row.anchor);
  const slug = row.contract.split('/')[1];
  if (!fs.existsSync(path.join(root, 'specs', slug))) {
    return {
      ...base,
      skipped: true,
      reason: `the specification ${slug} is absent from the tree`,
    };
  }

  const file = path.join(root, row.contract);
  if (!fs.existsSync(file)) {
    return fail(base, 'SET_MOVED', `${row.id} binds ${row.contract}, which does not exist`);
  }

  const text = fs.readFileSync(file, 'utf8');
  const occurrences = text.split(anchor).length - 1;
  if (occurrences === 0) {
    return fail(base, 'SET_ANCHOR', `${row.id} names no anchor the contract carries: ${JSON.stringify(anchor)}`);
  }
  if (occurrences > 1) {
    return fail(base, 'SET_ANCHOR', `${row.id} names an anchor the contract carries ${occurrences} times: ${JSON.stringify(anchor)}`);
  }

  const joined = blockWith(text, anchor);
  const inCode = await arrayOf(row);
  const inContract = joined === null ? null : extractEnumeration(joined, anchor);

  if (row.skip) {
    if (joined !== null && carriesEvery(joined, inCode)) {
      return fail(base, 'SET_STALE', `${row.id} is skipped but its block carries every member of ${row.symbol}: the repair has landed, remove the entry`);
    }
    if (inContract !== null && compareLists(inContract, inCode).ok) {
      return fail(base, 'SET_STALE', `${row.id} is skipped but its comparison holds: the repair has landed, remove the entry`);
    }
    return { ...base, skipped: true, owner: row.skip.owner, since: row.skip.since, reason: row.skip.reason };
  }

  if (inContract === null) {
    return fail(base, 'SET_ANCHOR', `${row.id} is followed by no run of two or more in ${row.contract}`);
  }

  if (!compareLists(inContract, inCode).ok) {
    return fail(
      base,
      'SET_DRIFT',
      `${row.id} binds ${row.contract}: in the contract ${JSON.stringify(inContract)}, in the code ${JSON.stringify(inCode)}`,
      { inContract, inCode },
    );
  }

  return { ...base, ok: true, inContract, inCode };
}

function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'speclevel-sets-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A synthetic tree with one specification's contract and the module it binds. */
function synthetic(t, contractText, code) {
  const root = scratch(t);
  const dir = path.join(root, 'specs', 'demo', 'contracts');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'demo.md'), contractText);
  const module = path.join(root, 'code.mjs');
  fs.writeFileSync(module, `export const LIST = Object.freeze(${JSON.stringify(code)});\n`);
  return { root, module };
}

function demoRow(t, contractText, code, extra = {}) {
  const built = synthetic(t, contractText, code);
  const row = {
    id: 'demo',
    contract: 'specs/demo/contracts/demo.md',
    anchor: 'The set is',
    symbol: 'LIST',
    module: built.module,
    ...extra,
  };
  return { row, root: built.root };
}

// --- the cell-reading rule -------------------------------------------------

cases("a single code span is markup and is read without its wrapper (+2)", {
  "a single code span is markup and is read without its wrapper": () => {
  assert.equal(readCell('`constant in code`'), 'constant in code');
  assert.equal(readCell('` x `'), 'x');
},
  "a two-backtick wrapper keeps the literal backticks inside it": () => {
  assert.equal(readCell('`` `_Type:` is one of ``'), '`_Type:` is one of');
  assert.equal(readCell('`` `SUBSET_ARTIFACTS` declares them ``'), '`SUBSET_ARTIFACTS` declares them');
},
  "an escaped pipe and an escaped backtick lose the backslash": () => {
  assert.equal(readCell('`\\| \\`--only\\` \\|`'), '| `--only` |');
},
});



cases("a value without a wrapper is read as it stands (+2)", {
  "a value without a wrapper is read as it stands": () => {
  assert.equal(readCell('constant in code'), 'constant in code');
  assert.equal(readCell(' a b '), ' a b ');
},
  "a block carries every member only as whole words": () => {
  assert.equal(carriesEvery('`a`, `b` and `c`', ['a', 'b', 'c']), true);
  assert.equal(carriesEvery('a b', ['a', 'b', 'c']), false);
},
  "a member inside a longer word or identifier is not carried": () => {
  assert.equal(carriesEvery('alpha a1 xa_', ['a']), false);
  assert.equal(carriesEvery('a.b', ['a']), false);
  assert.equal(carriesEvery('a-b', ['a']), false);
  assert.equal(carriesEvery('a_b', ['a']), false);
  assert.equal(carriesEvery('intent\\|architecture', ['intent', 'architecture']), true);
},
});

// --- the closure rule ------------------------------------------------------



// --- the live rows ---------------------------------------------------------

// The specification text is a planning artefact and not source (`.gitignore`), so a checkout cut
// for CI carries no `specs/`: a test that binds a contract skips with the absent specification,
// exactly as the neighbouring contract-reading suites do, rather than failing on an absent tree.
// A row skips only when the specification that holds its contract is absent — not when the contract
// alone is missing: a contract that moved inside a present directory is a `SET_MOVED` failure.
function absent(...ids) {
  const slugs = [
    ...new Set(ids.map((id) => BINDINGS[id].contract.split(/[\\/]/)[1])),
  ].filter((slug) => !fs.existsSync(path.resolve(ROOT, 'specs', slug)));
  return slugs.length
    ? `the live specification is absent: ${slugs.map((slug) => `specs/${slug}`).join('; ')}`
    : false;
}

const ROWS_ABSENT = absent('rows');
const LIVE_ABSENT = absent('only', 'only-usage', 'frame', 'task-types', 'task-tests');
const SKIP_ABSENT = absent('only-cli', 'only-criterion');
const SET_ABSENT = absent('count-words', 'set-nouns');

// The contract the two set rows bind, read once: the drift test below copies it and moves one side.
const SETS_CONTRACT = SET_ABSENT
  ? null
  : fs.readFileSync(path.resolve(ROOT, BINDINGS['set-nouns'].contract), 'utf8');

test('the row-set row compares equal and names every row', { skip: ROWS_ABSENT }, async () => {
  const result = await verdict(BINDINGS.rows, ROOT);
  assert.equal(result.ok, true, result.message ?? 'rows was not compared');
  assert.deepEqual(result.inContract, ROW_IDS);
});

test('each live row compares equal against its contract', { skip: LIVE_ABSENT }, async (t) => {
  for (const id of ['only', 'only-usage', 'frame', 'task-types', 'task-tests']) {
    const result = await verdict(BINDINGS[id], ROOT);
    if (result.inContract) t.diagnostic(`${id} reads ${result.inContract.join(', ')}`);
    assert.equal(result.ok, true, result.message ?? `${id} was not compared`);
    assert.deepEqual(result.inContract, result.inCode, `${id} reads the same in both places`);
  }
});

test('the counted-set rows compare equal, and the row-set row carries both before rows', { skip: SET_ABSENT || ROWS_ABSENT }, async (t) => {
  for (const id of ['count-words', 'set-nouns']) {
    const result = await verdict(BINDINGS[id], ROOT);
    if (result.inContract) t.diagnostic(`${id} reads ${result.inContract.join(', ')}`);
    assert.equal(result.ok, true, result.message ?? `${id} was not compared`);
    assert.deepEqual(result.inContract, result.inCode, `${id} reads the same in both places`);
  }
  const rows = await verdict(BINDINGS.rows, ROOT);
  assert.equal(rows.ok, true, rows.message ?? 'rows was not compared');
  assert.deepEqual(rows.inContract.slice(-3), ['count-words', 'set-nouns', 'rows'], 'the two ids sit before the last row');
});

test('the two stale rows report their owner, date and repair', { skip: SKIP_ABSENT }, async () => {
  for (const id of ['only-cli', 'only-criterion']) {
    const result = await verdict(BINDINGS[id], ROOT);
    assert.equal(result.skipped, true, result.message ?? `${id} was not skipped`);
    assert.equal(result.owner, 'speclevel-mvp');
    assert.equal(result.since, '2026-12-11');
    assert.match(result.reason, /backticked tokens separated by commas/);
  }
});

// R3.4: the closed set binding.md fixes. `skip` is present only on the two
// skipped rows; every other row carries the five fields without it.
const ROW_FIELDS = ['id', 'contract', 'anchor', 'symbol', 'module', 'skip'];

cases("no row carries a field outside the closed set the contract fixes (+2)", {
  "no row carries a field outside the closed set the contract fixes": () => {
  for (const id of ROW_IDS) {
    const fields = ROW_FIELDS.filter((field) => field !== 'skip' || BINDINGS[id].skip !== undefined);
    assert.deepEqual(Object.keys(BINDINGS[id]), fields, `${id} carries the contract's fields only`);
  }
},
  "the table and the row list hold the same ids in the same order": () => {
  const drift = keyDrift(BINDINGS, ROW_IDS);
  assert.deepEqual(
    Object.keys(BINDINGS),
    ROW_IDS,
    `the table is missing [${drift.missing}] or extra [${drift.extra}]`,
  );
},
  "a table keyed with an extra id is drift": () => {
  const table = { ...BINDINGS, ghost: BINDINGS.only };
  assert.deepEqual(keyDrift(table, ROW_IDS), { missing: [], extra: ['ghost'] });
  const short = { only: BINDINGS.only };
  assert.deepEqual(keyDrift(short, ROW_IDS).missing.includes('frame'), true);
},
});



// --- extraction ------------------------------------------------------------

test('a value the code holds and the contract omits is drift', async (t) => {
  const { row, root } = demoRow(t, 'The set is `a`, `b`.\n', ['a', 'b', 'c']);
  const result = await verdict(row, root);
  assert.equal(result.ok, false);
  assert.equal(result.code, 'SET_DRIFT');
  assert.deepEqual(result.inContract, ['a', 'b']);
  assert.deepEqual(result.inCode, ['a', 'b', 'c']);
});

test('a value the contract names and the code lacks is drift', async (t) => {
  const { row, root } = demoRow(t, 'The set is `a`, `b`, `c`.\n', ['a', 'b']);
  const result = await verdict(row, root);
  assert.equal(result.code, 'SET_DRIFT');
  assert.deepEqual(result.inContract, ['a', 'b', 'c']);
  assert.deepEqual(result.inCode, ['a', 'b']);
});

test('a duplicate on either side is refused', async (t) => {
  const contract = demoRow(t, 'The set is `a`, `a`, `b`.\n', ['a', 'a', 'b']);
  assert.equal((await verdict(contract.row, contract.root)).code, 'SET_DRIFT');
  const code = demoRow(t, 'The set is `a`, `b`.\n', ['a', 'b', 'b']);
  assert.equal((await verdict(code.row, code.root)).code, 'SET_DRIFT');
});

test('a run of one token is no enumeration', async (t) => {
  const { row, root } = demoRow(t, 'The set is `a` alone.\n', ['a']);
  const result = await verdict(row, root);
  assert.equal(result.code, 'SET_ANCHOR');
});

test('a vanished anchor fails', async (t) => {
  const { row, root } = demoRow(t, 'Nothing here enumerates anything.\n', ['a']);
  assert.equal((await verdict(row, root)).code, 'SET_ANCHOR');
});

test('a doubled anchor fails', async (t) => {
  const { row, root } = demoRow(t, 'The set is `a`, `b`. The set is `c`, `d`.\n', ['a', 'b']);
  const result = await verdict(row, root);
  assert.equal(result.code, 'SET_ANCHOR');
  assert.match(result.message, /2 times/);
});

test('a block written across three lines is joined before it is read', async (t) => {
  const { row, root } = demoRow(t, 'The set is\n`a`, `b`,\n`c`.\n', ['a', 'b', 'c']);
  const result = await verdict(row, root);
  assert.equal(result.ok, true, result.message);
  assert.deepEqual(result.inContract, ['a', 'b', 'c']);
});

// The set list is bound in both directions: one side moving alone is drift, and the verdict names
// both lists by value. Both cases run over a temporary copy and reuse the row's own anchor.
test('the set list is bound in both directions over a temporary copy', { skip: SET_ABSENT }, async (t) => {
  const prose = path.resolve(TEST_DIR, BINDINGS['set-nouns'].module);
  const widened = SETS_CONTRACT.replace('| set noun | `values`', '| set noun | `paragraphs`, `values`');
  assert.notEqual(widened, SETS_CONTRACT, 'the set noun row is the cell the copy widens');
  const contract = demoRow(t, widened, [...SET_NOUNS], {
    id: 'set-nouns',
    anchor: BINDINGS['set-nouns'].anchor,
    symbol: 'SET_NOUNS',
    module: prose,
  });
  const added = await verdict(contract.row, contract.root);
  assert.equal(added.code, 'SET_DRIFT');
  assert.deepEqual(added.inContract, ['paragraphs', ...SET_NOUNS]);
  assert.deepEqual(added.inCode, [...SET_NOUNS]);

  const short = SET_NOUNS.slice(0, -1);
  const constant = demoRow(t, SETS_CONTRACT, short, {
    id: 'set-nouns',
    anchor: BINDINGS['set-nouns'].anchor,
  });
  const removed = await verdict(constant.row, constant.root);
  assert.equal(removed.code, 'SET_DRIFT');
  assert.deepEqual(removed.inContract, [...SET_NOUNS]);
  assert.deepEqual(removed.inCode, short);
});

// --- the verdicts that do not compare --------------------------------------

test('a specification absent from the tree is a skip naming it', async (t) => {
  const root = scratch(t);
  const row = {
    id: 'ghost',
    contract: 'specs/ghost/contracts/ghost.md',
    anchor: 'The set is',
    symbol: 'LIST',
    module: path.join(root, 'code.mjs'),
  };
  const result = await verdict(row, root);
  assert.equal(result.skipped, true);
  assert.match(result.reason, /ghost/);
});

test('a contract missing under a present specification is SET_MOVED', async (t) => {
  const root = scratch(t);
  fs.mkdirSync(path.join(root, 'specs', 'demo'), { recursive: true });
  const row = {
    id: 'demo',
    contract: 'specs/demo/contracts/demo.md',
    anchor: 'The set is',
    symbol: 'LIST',
    module: path.join(root, 'code.mjs'),
  };
  assert.equal((await verdict(row, root)).code, 'SET_MOVED');
});

test('a skip row reports its owner, date and repair while neither condition holds', async (t) => {
  const skip = { owner: 'demo-owner', since: '2026-12-11', reason: 'the repair is to list them as tokens' };
  const { row, root } = demoRow(t, 'The set is `a`, `b`.\n', ['a', 'b', 'c', 'd'], { skip });
  const result = await verdict(row, root);
  assert.equal(result.skipped, true);
  assert.equal(result.owner, 'demo-owner');
  assert.equal(result.since, '2026-12-11');
  assert.equal(result.reason, 'the repair is to list them as tokens');
});

test('a skip row fails once its block carries every member without extracting', async (t) => {
  const skip = { owner: 'demo-owner', since: '2026-12-11', reason: 'one code span' };
  const { row, root } = demoRow(t, 'The set is `a\\|b\\|c`.\n', ['a', 'b', 'c'], { skip });
  const result = await verdict(row, root);
  assert.equal(result.code, 'SET_STALE');
  assert.match(result.message, /remove the entry/);
});

test('a skip row fails once its comparison holds', async (t) => {
  const skip = { owner: 'demo-owner', since: '2026-12-11', reason: 'one code span' };
  const { row, root } = demoRow(t, 'The set is `a`, `b`.\n', ['a', 'b'], { skip });
  assert.equal((await verdict(row, root)).code, 'SET_STALE');
});
