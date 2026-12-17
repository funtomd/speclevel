// The phrase table and the resolution it drives (Requirements 2.1, 2.4, 2.5, 2.6).
//
// The file is data and the specification is its source of truth: the first test compares the
// shipped `src/verbs/phrases.json` with the contract's own table, one row at a time, the way
// `test/verbs.test.js` compares the verb table. The rest prove the consequences: every stored
// phrase walks to its verb, a miss returns the verb list with one question, two rows of equal
// length return the question and never the first row, the longest match wins, the normalisation
// cases the contract names, the slug derivation and the alias.

import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  deriveSlug,
  deriveSubjectSlug,
  keywordRows,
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
cases("the phrase file is ASCII and decodes to the Russian phrases (+2)", {
  "the phrase file is ASCII and decodes to the Russian phrases": () => {
  const raw = readFileSync(new URL('../src/verbs/phrases.json', import.meta.url), 'utf8');
  assert.match(raw, /^[\x00-\x7F]*$/, 'phrases.json carries a non-ASCII byte');
  assert.match(raw, /\\u04/, 'phrases.json stores no \\u escape');
  const spec = phraseFamilies(PHRASES).find((family) => family.verb === 'spec');
  assert.ok(spec.phrases.includes('\u043d\u0430\u043f\u0438\u0448\u0438 \u0441\u043f\u0435\u043a\u0443'), 'a Russian phrase did not decode');
},
  "the table is read once and reports the shipped file": () => {
  assert.equal(phraseTable(), phraseTable(), 'the phrase table is read once');
  assert.equal(phraseFamilies(), phraseTable().families, 'the rows are the shipped file\'s rows');
},
  "every stored phrase resolves to its family's verb": () => {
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
},
});


// Requirement 2.1: every phrase row walks to its verb.

// Requirement 2.6: `implement` is the go phrase, and it is no alias of any other verb.
cases("the alias `implement` resolves to `go` (+2)", {
  "the alias `implement` resolves to `go`": () => {
  const resolution = resolveText('implement', { families: phraseFamilies(PHRASES) });
  assert.equal(resolution.verb, 'go');
  assert.equal(resolution.matched, 'implement');
},
  "a text that matches no row returns the verb list with one question and no verb": () => {
  const resolution = resolveText('a an the to every each becomes', { families: phraseFamilies(PHRASES) });
  assert.equal(resolution.verb, null);
  assert.equal(resolution.slug, null);
  assert.equal(resolution.line, null);
  assert.deepEqual(resolution.verbs, verbCommands());
  assert.equal(typeof resolution.question, 'string');
  assert.match(resolution.question, /no verb matches/);
},
  "two rows of equal length yield the question, not the first row": () => {
  const text = 'write a spec where are we';
  const resolution = resolveText(text, { families: phraseFamilies(PHRASES) });
  assert.equal(resolution.verb, null, 'the resolution took a row instead of asking');
  assert.equal(resolution.line, null);
  assert.equal(typeof resolution.question, 'string');
  assert.match(resolution.question, /more than one verb/);
  assert.match(resolution.question, /spec/);
  assert.match(resolution.question, /status/);
},
});

// Requirement 2.4: a text made only of filler words names no object, so it keeps the verb list and
// one question, and never a guessed verb.

// Requirement 2.5: two rows whose matched phrases have the same length are the question, never the
// first row. `write a spec` and `where are we` are both twelve characters.

// The same length rule, proved on a table a caller injects, so it does not depend on which shipped
// phrases happen to tie: two families whose only phrase is the one word are the same length.
cases("two rows of one word each are an ambiguity, and a longer rival breaks the tie (+2)", {
  "two rows of one word each are an ambiguity, and a longer rival breaks the tie": () => {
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
},
  "the longest match wins when the lengths differ": () => {
  // `review the spec` is fifteen characters; `status` is six, and both occur whole.
  const resolution = resolveText('review the spec status', { families: phraseFamilies(PHRASES) });
  assert.equal(resolution.verb, 'review');
  assert.equal(resolution.matched, 'review the spec');
},
  "the normalisation cases the contract names": () => {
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
},
});


// The normalisation the contract names: lower case, every whitespace run collapsed into one space,
// punctuation replaced with a space, and the ends trimmed.

// A substring that cuts a word is not a phrase occurrence: `rewrite a spec` contains `write a spec`
// only across the `w`, which is not a word boundary. The keyword rule then reads the text for what it
// says, so the assertion is about the phrase and not about a miss.
cases("a phrase that cuts a word does not match (+2)", {
  "a phrase that cuts a word does not match": () => {
  const resolution = resolveText('rewrite a spec', { families: phraseFamilies(PHRASES) });
  assert.notEqual(resolution.matched, 'write a spec', 'a phrase matched across a word boundary');
  assert.equal(resolution.verb, 'new', 'the keyword `spec` picked the verb instead');
},
  "the derived slug follows the contract's rule": () => {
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
},
  "a matching --slug wins over the derivation, and a bad one falls through to it": () => {
  const families = phraseFamilies(PHRASES);
  const given = resolveText('write a spec for billing', { families, slug: 'billing' });
  assert.equal(given.slug, 'billing');
  assert.equal(given.line, 'spec billing, heavy lane');

  const bad = resolveText('write a spec for billing', { families, slug: 'Not_A_Slug' });
  assert.equal(bad.slug, 'write-spec-billing');
},
});



// The keyword rule: a text no stored phrase carries is read for its first intent word, in the file's
// order, and the resolution says which word matched. The rows below are the contract's table, one case
// per row, plus the rows checked before it when a text carries two intents.
const KEYWORD_CASES = [
  ['fix the broken undo', 'fix', 'broken'],
  ['there is a bug in the cart', 'fix', 'bug'],
  ['a regression in the totals', 'fix', 'regression'],
  ['fix the totals', 'fix', 'fix'],
  ['check the wording', 'check', 'check'],
  ['validate the plan', 'check', 'validate'],
  ['lint the placeholders', 'check', 'lint'],
  ['verify the spec is complete', 'check', 'verify the spec'],
  ['review the ledger', 'review', 'review'],
  ['execute the wave', 'go', 'execute'],
  ['carry out the rewrite', 'go', 'carry out'],
  ['run the tasks', 'go', 'run the tasks'],
  ['close the release', 'close', 'close'],
  ['finish the spec', 'close', 'finish the spec'],
  ['add a feature flag', 'new', 'feature'],
  ['build the export', 'new', 'build'],
  ['new shopping cart', 'new', 'new'],
];

cases("every keyword row maps its words to its verb, and says which word matched (+2)", {
  "every keyword row maps its words to its verb, and says which word matched": () => {
  for (const [text, verb, word] of KEYWORD_CASES) {
    const resolution = resolveText(text, { families: phraseFamilies(PHRASES) });
    assert.equal(resolution.verb, verb, `"${text}" resolved to ${resolution.verb}, not ${verb}`);
    assert.equal(resolution.matched, word, `"${text}": the matched keyword`);
    assert.equal(resolution.note, `no stored phrase matched; the keyword "${word}" picked ${verb}`);
    assert.equal(resolution.lane, null, 'a keyword row names a verb, not a lane');
    assert.match(resolution.slug, /^[a-z0-9][a-z0-9-]*$/, `"${text}": the derived slug`);
  }
},
  "the keyword rows are checked in order, so a text carrying two intents takes the earlier one": () => {
  // `bug` is the first row and `add` the last, so a text carrying both is a defect.
  const both = resolveText('add a fix for the bug', { families: phraseFamilies(PHRASES) });
  assert.equal(both.verb, 'fix');
  assert.equal(both.matched, 'bug');

  // `check` sits before `spec`, so a text carrying both is the check.
  const ordered = resolveText('check the spec for drift', { families: phraseFamilies(PHRASES) });
  assert.equal(ordered.verb, 'check');

  // A stored phrase still wins over the keyword rule: `implement` is the `go` alias, and the keyword
  // of the same name never reaches the text.
  const stored = resolveText('implement the queue', { families: phraseFamilies(PHRASES) });
  assert.equal(stored.verb, 'go');
  assert.equal(stored.matched, 'implement');
  assert.equal(stored.note, null, 'a phrase hit carries no keyword note');
},
  "the keyword slug is derived from the text, not a constant": () => {
  const resolution = resolveText('fix the broken undo', { families: phraseFamilies(PHRASES) });
  assert.equal(resolution.verb, 'fix');
  assert.equal(resolution.slug, 'undo', 'the intent word is set aside and the subject stays');
  assert.equal(resolution.line, 'fix undo');

  // A text made only of its own intent words falls back to the plain derivation instead of naming
  // nothing, so the printed line is still one the verb can be run with.
  assert.equal(deriveSubjectSlug('fix the bug', ['bug', 'broken', 'regression', 'fix']), 'fix-bug');
  assert.equal(deriveSlug('fix the bug'), 'fix-bug');
  assert.notEqual(
    resolveText('fix the export', { families: phraseFamilies(PHRASES) }).slug,
    resolveText('fix the import', { families: phraseFamilies(PHRASES) }).slug,
  );
},
});



// A request made only of filler words names no object: it is the one text that still asks, because a
// slug derived from `the` or `to` would be a guess with nothing behind it.
const FILLER_ONLY = 'the a an to every each becomes';

cases("a text no phrase and no keyword carries keeps the verb list and one question when it names no object (+2)", {
  "a text no phrase and no keyword carries keeps the verb list and one question when it names no object": () => {
  const resolution = resolveText(FILLER_ONLY, { families: phraseFamilies(PHRASES) });
  assert.equal(resolution.verb, null);
  assert.equal(resolution.note, null);
  assert.match(resolution.question, /no verb matches/);
},
  "a request with no intent word resolves to new with a slug built from its object": () => {
  const priority = resolveText('add a priority to every task', { families: phraseFamilies(PHRASES) });
  assert.equal(priority.verb, 'new');
  assert.equal(priority.slug, 'priority-task', 'the leading verb, articles and filler are dropped');

  const gerund = resolveText('Removing a task becomes undoable', { families: phraseFamilies(PHRASES) });
  assert.equal(gerund.verb, 'new');
  assert.equal(gerund.slug, 'task-undoable', 'a leading gerund names the act, not the object');

  for (const resolution of [priority, gerund]) {
    assert.match(resolution.slug, /^[a-z0-9]+(-[a-z0-9]+)*$/, 'a sentence shape never reaches a slug');
    assert.equal(resolution.line, `new ${resolution.slug}`);
    assert.equal(resolution.question, null);
  }
  assert.equal(priority.note, 'no stored phrase matched; the keyword "add" picked new');
  assert.equal(gerund.note, 'no stored phrase matched; no defect word, so new');

  // A single noun is the whole request, and a defect word still wins over the default.
  assert.equal(resolveText('priority', { families: phraseFamilies(PHRASES) }).slug, 'priority');
  assert.equal(
    resolveText('priority', { families: phraseFamilies(PHRASES) }).note,
    'no stored phrase matched; no defect word, so new',
  );
  const defect = resolveText('the export fails', { families: phraseFamilies(PHRASES) });
  assert.equal(defect.verb, 'fix');
  assert.equal(defect.slug, 'export');
  assert.equal(defect.matched, 'fails');
  assert.equal(resolveText('a crash in the export', { families: phraseFamilies(PHRASES) }).verb, 'fix');
},
  "every keyword row names a verb the table carries and at least one word": () => {
  const rows = keywordRows(PHRASES);
  assert.ok(rows.length >= 6, 'the keyword rule carries the contract\'s rows');
  for (const row of rows) {
    assert.ok(verbCommands().includes(row.verb), `"${row.verb}" is not a verb of the table`);
    assert.ok(Array.isArray(row.words) && row.words.length > 0, `"${row.verb}" names no word`);
  }
},
});

// The Russian defect words and `bugfix`, as whole tokens: a Russian bugfix request must not fall
// through to new, and a word that merely contains a defect word must not match.
const RUSSIAN_DEFECT_WORDS = [
  'bugfix', 'багфикс', 'баг', 'баги', 'бага', 'багу', 'багом', 'баге',
  'ошибка', 'ошибки', 'ошибку', 'ошибке', 'ошибкой', 'ошибок',
  'исправь', 'исправить', 'исправление', 'почини', 'починить', 'фикс', 'фиксить',
];

cases("Russian defect words and bugfix resolve to fix only as whole tokens (+2)", {
  "Russian defect words and bugfix resolve to fix only as whole tokens": () => {
  const families = phraseFamilies(PHRASES);
  for (const word of RUSSIAN_DEFECT_WORDS) {
    const resolution = resolveText(word, { families });
    assert.equal(resolution.verb, 'fix', `"${word}" resolved to ${resolution.verb}, not fix`);
    assert.equal(resolution.matched, word, `"${word}": the matched keyword`);
  }
},
  "a word that only contains a defect word, and a feature sentence, stay out of fix": () => {
  const families = phraseFamilies(PHRASES);
  for (const text of ['ошибочный', 'ошибочно', 'prefix', 'fixture', 'add a dashboard for reports']) {
    const resolution = resolveText(text, { families });
    assert.equal(resolution.verb, 'new', `"${text}" resolved to ${resolution.verb}, not new`);
    assert.notEqual(resolution.matched, 'fix', `"${text}" matched a defect keyword across a token boundary`);
  }
},
  "the real Russian bugfix request resolves to fix with a subject slug and honours --slug": () => {
  const families = phraseFamilies(PHRASES);
  const text = 'нам нужно ставить спеку на багфикс описание бага';
  const resolution = resolveText(text, { families });
  assert.equal(resolution.verb, 'fix', 'a Russian bugfix request must not fall to new');
  assert.equal(resolution.matched, 'багфикс');
  assert.equal(resolution.slug, 'описание', 'the filler and intent words leave the subject noun');
  assert.equal(resolution.line, 'fix описание');
  assert.equal(resolution.note, 'no stored phrase matched; the keyword "багфикс" picked fix');

  const given = resolveText(text, { families, slug: 'bug-description' });
  assert.equal(given.verb, 'fix');
  assert.equal(given.slug, 'bug-description');
  assert.equal(given.line, 'fix bug-description');
},
  "Russian stop words never strip a meaningful object noun and English derivation is unchanged": () => {
  assert.equal(deriveSlug('нам нужно ставить спеку'), null);
  assert.equal(deriveSubjectSlug('починить ошибку в корзине', ['починить', 'ошибку', 'почини', 'ошибка']), 'корзине');
  assert.equal(resolveText('fix the broken undo', { families: phraseFamilies(PHRASES) }).slug, 'undo');
  assert.equal(resolveText('fix the bug', { families: phraseFamilies(PHRASES) }).slug, 'fix-bug');
},
});

// The two measured requests of the flow/reliability unit: a feature with no intent word resolves to
// `new` with a slug built from its object, and the leading verb or gerund never reaches the slug.
