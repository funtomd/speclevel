// The phrase table and the resolution it drives (Requirements 2.1, 2.4, 2.5, 2.6).
//
// The file is data and the specification is its source of truth: the first test compares the
// shipped `src/verbs/phrases.json` with the contract's own table, one row at a time, the way
// `test/verbs.test.js` compares the verb table. The rest prove the consequences: every stored
// phrase walks to its verb, a miss returns the verb list with one question, two rows of equal
// length return the question and never the first row, the longest match wins, the normalisation
// cases the contract names, the slug derivation and the alias.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  deriveSlug,
  normalise,
  phraseFamilies,
  phraseTable,
  resolveText,
} from '../src/commands/resolve.js';
import { verbCommands } from '../src/verbs.js';

const PHRASES = JSON.parse(readFileSync(new URL('../src/verbs/phrases.json', import.meta.url), 'utf8'));

// The contract is a planning artefact and not source: a checkout cut from master has no `specs/`,
// so the row-for-row comparison skips with the missing path exactly as the other contract-reading
// tests do.
const CONTRACT = new URL('../specs/verb-surface/contracts/cli.md', import.meta.url);
const CONTRACT_LIVE = (() => {
  try {
    return { text: readFileSync(CONTRACT, 'utf8'), missing: null };
  } catch {
    return { text: null, missing: 'the live specification is absent: specs/verb-surface/contracts/cli.md' };
  }
})();

// The contract stores the Russian phrases as JSON-style `\uXXXX` escapes; decode them so the two
// sides compare as text and not as escape spelling.
function decode(phrase) {
  return JSON.parse(`"${phrase.replace(/"/g, '\\"')}"`);
}

// The rows of "### Free text, resolved through a closed table": the intent family, its stored
// phrases and the verb, in the table's own order.
function contractRows() {
  const heading = '### Free text, resolved through a closed table';
  const start = CONTRACT_LIVE.text.indexOf(heading);
  assert.notEqual(start, -1, 'the contract holds the "Free text" section');
  const rest = CONTRACT_LIVE.text.slice(start + heading.length);
  const end = rest.indexOf('\n### ', 1);
  const section = end === -1 ? rest : rest.slice(0, end);

  const rows = [];
  for (const line of section.split(/\r?\n/)) {
    if (!line.startsWith('| `') && !/^\|\s/.test(line)) {
      continue;
    }
    const cells = line.split('|').slice(1, -1).map((cell) => cell.trim());
    if (cells.length < 3) {
      continue;
    }
    const [family, phrasesCell, verbCell] = cells;
    const verb = /`([^`]+)`/.exec(verbCell)?.[1];
    if (verb === undefined) {
      continue;
    }
    const phrases = [...phrasesCell.matchAll(/`([^`]+)`/g)].map((match) => decode(match[1]));
    rows.push({ intent: family, phrases, verb });
  }
  return rows;
}

test('the shipped phrase table is the contract\'s table, one row at a time', {
  skip: CONTRACT_LIVE.missing || false,
}, () => {
  const expected = contractRows();
  assert.ok(expected.length >= 5, 'the contract\'s phrase table was parsed');

  const shipped = phraseFamilies(PHRASES);
  assert.equal(shipped.length, expected.length, 'the shipped table has a different number of families');
  for (let index = 0; index < expected.length; index += 1) {
    const want = expected[index];
    const got = shipped[index];
    assert.equal(got.intent, want.intent, `row ${index}: the intent family`);
    assert.deepEqual(got.phrases, want.phrases, `row ${index}: the stored phrases`);
    assert.equal(got.verb, want.verb, `row ${index}: the verb`);
    assert.ok(['heavy', 'light', 'named'].includes(got.lane), `row ${index}: the lane is a known kind`);
    assert.equal(typeof got.slug, 'boolean', `row ${index}: the slug requirement is a boolean`);
  }
});

// The brief is explicit: the phrases are stored as Unicode escapes so the data file stays ASCII.
test('the phrase file is ASCII and decodes to the Russian phrases', () => {
  const raw = readFileSync(new URL('../src/verbs/phrases.json', import.meta.url), 'utf8');
  assert.match(raw, /^[\x00-\x7F]*$/, 'phrases.json carries a non-ASCII byte');
  assert.match(raw, /\\u04/, 'phrases.json stores no \\u escape');
  const spec = phraseFamilies(PHRASES).find((family) => family.verb === 'spec');
  assert.ok(spec.phrases.includes('\u043d\u0430\u043f\u0438\u0448\u0438 \u0441\u043f\u0435\u043a\u0443'), 'a Russian phrase did not decode');
});

test('the table is read once and reports the shipped file', () => {
  assert.equal(phraseTable(), phraseTable(), 'the phrase table is read once');
  assert.equal(phraseFamilies(), phraseTable().families, 'the rows are the shipped file\'s rows');
});

// Requirement 2.1: every phrase row walks to its verb.
test('every stored phrase resolves to its family\'s verb', () => {
  for (const family of phraseFamilies(PHRASES)) {
    for (const phrase of family.phrases) {
      const resolution = resolveText(phrase, { families: phraseFamilies(PHRASES) });
      assert.equal(
        resolution.verb,
        family.verb,
        `"${phrase}" resolved to ${resolution.verb}, not ${family.verb}`,
      );
      assert.equal(resolution.matched, normalise(phrase), `"${phrase}": the matched phrase`);
    }
  }
});

// Requirement 2.6: `implement` is the go phrase, and it is no alias of any other verb.
test('the alias `implement` resolves to `go`', () => {
  const resolution = resolveText('implement', { families: phraseFamilies(PHRASES) });
  assert.equal(resolution.verb, 'go');
  assert.equal(resolution.matched, 'implement');
});

// Requirement 2.4: no row means the verb list and one question, and never a guess.
test('a text that matches no row returns the verb list with one question and no verb', () => {
  const resolution = resolveText('\u0434\u043e\u0431\u0430\u0432\u044c \u043c\u0438\u0433\u0440\u0430\u0446\u0438\u044e \u0442\u043e\u043a\u0435\u043d\u043e\u0432', { families: phraseFamilies(PHRASES) });
  assert.equal(resolution.verb, null);
  assert.equal(resolution.slug, null);
  assert.equal(resolution.line, null);
  assert.deepEqual(resolution.verbs, verbCommands());
  assert.equal(typeof resolution.question, 'string');
  assert.match(resolution.question, /no verb matches/);
});

// Requirement 2.5: two rows whose matched phrases have the same length are the question, never the
// first row. `write a spec` and `where are we` are both twelve characters.
test('two rows of equal length yield the question, not the first row', () => {
  const text = 'write a spec where are we';
  const resolution = resolveText(text, { families: phraseFamilies(PHRASES) });
  assert.equal(resolution.verb, null, 'the resolution took a row instead of asking');
  assert.equal(resolution.line, null);
  assert.equal(typeof resolution.question, 'string');
  assert.match(resolution.question, /more than one verb/);
  assert.match(resolution.question, /spec/);
  assert.match(resolution.question, /status/);
});

// The same length rule, proved on a table a caller injects, so it does not depend on which shipped
// phrases happen to tie: two families whose only phrase is the one word are the same length.
test('two rows of one word each are an ambiguity, and a longer rival breaks the tie', () => {
  const families = [
    { intent: 'a', verb: 'go', lane: 'named', slug: true, phrases: ['alpha'] },
    { intent: 'b', verb: 'fix', lane: 'light', slug: true, phrases: ['beta'] },
    { intent: 'c', verb: 'spec', lane: 'heavy', slug: true, phrases: ['alpha beta'] },
  ];
  assert.equal(resolveText('alpha', { families }).verb, 'go');
  assert.equal(resolveText('alpha beta', { families }).verb, 'spec');

  const tied = [
    { intent: 'a', verb: 'go', lane: 'named', slug: true, phrases: ['gamma'] },
    { intent: 'b', verb: 'fix', lane: 'light', slug: true, phrases: ['delta'] },
  ];
  const resolution = resolveText('gamma delta', { families: tied });
  assert.equal(resolution.verb, null);
  assert.match(resolution.question, /more than one verb/);
});

test('the longest match wins when the lengths differ', () => {
  // `review the spec` is fifteen characters; `status` is six, and both occur whole.
  const resolution = resolveText('review the spec status', { families: phraseFamilies(PHRASES) });
  assert.equal(resolution.verb, 'review');
  assert.equal(resolution.matched, 'review the spec');
});

// The normalisation the contract names: lower case, every whitespace run collapsed into one space,
// punctuation replaced with a space, and the ends trimmed.
test('the normalisation cases the contract names', () => {
  const families = phraseFamilies(PHRASES);
  const cases = [
    ['WRITE A SPEC', 'spec'],
    ['   write    a   spec   ', 'spec'],
    ['Write a spec!!!', 'spec'],
    ['write a spec, please', 'spec'],
  ];
  for (const [text, verb] of cases) {
    assert.equal(resolveText(text, { families }).verb, verb, `"${text}" did not normalise to ${verb}`);
  }
});

// A substring that cuts a word is not a phrase occurrence: `rewrite a spec` contains `write a spec`
// only across the `w`, which is not a word boundary.
test('a phrase that cuts a word does not match', () => {
  const resolution = resolveText('rewrite a spec', { families: phraseFamilies(PHRASES) });
  assert.equal(resolution.verb, null);
});

test('the derived slug follows the contract\'s rule', () => {
  // `write a spec for billing`: the words, without `a` and `for`, joined by hyphens.
  assert.equal(deriveSlug('write a spec for billing'), 'write-spec-billing');
  // Cut to four words.
  assert.equal(deriveSlug('one two three four five six'), 'one-two-three-four');
  // The healing words never reach a slug; a text made only of them derives nothing.
  assert.equal(deriveSlug('the a an please'), null);
  // Cut to sixty-three characters and trimmed of a trailing hyphen.
  const long = deriveSlug(`${'a'.repeat(40)} ${'b'.repeat(40)}`);
  assert.equal(long.length, 63);
  assert.doesNotMatch(long, /-$/);

  const resolution = resolveText('write a spec for billing', { families: phraseFamilies(PHRASES) });
  assert.equal(resolution.verb, 'spec');
  assert.equal(resolution.slug, 'write-spec-billing');
  assert.equal(resolution.lane, 'heavy');
  assert.equal(resolution.line, 'spec write-spec-billing, heavy lane');
});

test('a matching --slug wins over the derivation, and a bad one falls through to it', () => {
  const families = phraseFamilies(PHRASES);
  const given = resolveText('write a spec for billing', { families, slug: 'billing' });
  assert.equal(given.slug, 'billing');
  assert.equal(given.line, 'spec billing, heavy lane');

  const bad = resolveText('write a spec for billing', { families, slug: 'Not_A_Slug' });
  assert.equal(bad.slug, 'write-spec-billing');
});
