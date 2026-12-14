// The profile loader, and the verb registry a profile is judged against.
//
// The registry is the dispatcher's own table and not a second list, so the first test compares the
// two name by name and in order: a verb added to one and not the other fails here, which is the only
// way a loader can promise an implemented verb without a copy to drift. The loader is pure, so every
// other case is text in and an object out - no fixture directory, no file read, no subprocess.

import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';

import { PROFILE_FALLBACK, parseProfile, resolveProfile } from '../src/profile.js';
import { isImplemented, isKnown, verbRows, verbs, verbTable } from '../src/verbs.js';

const DEFAULT_FILE = '.speclevel/profiles/default.json';

cases("the registry is the dispatcher's table: the same names, in the same order (+2)", {
  "the registry is the dispatcher's table: the same names, in the same order": () => {
  const table = verbRows(verbTable()).map((row) => row.command);
  assert.deepEqual([...verbs], table, 'the registry and the table are one list');
  assert.ok(Object.isFrozen(verbs), 'the registry is frozen');
  for (const name of table) {
    assert.equal(isKnown(name), true, `${name} is known`);
    assert.equal(isImplemented(name), true, `${name} is implemented`);
  }
  assert.equal(isKnown('frobnicate'), false);
  assert.equal(isImplemented('frobnicate'), isKnown('frobnicate'), 'the two predicates answer alike');
},
  "the recording verb is a known, implemented verb": () => {
  assert.equal(isKnown('record'), true);
  assert.equal(isImplemented('record'), true);
},
  "a valid profile parses, and a duplicate or an unknown verb survives unchanged": () => {
  const text = JSON.stringify({ version: 1, name: 'default', verbs: ['check', 'check', 'bogus'] });
  const parsed = parseProfile(text, DEFAULT_FILE);

  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.profile, { version: 1, name: 'default', verbs: ['check', 'check', 'bogus'] });
  assert.deepEqual(parsed.profile.verbs, ['check', 'check', 'bogus'], 'nothing is deduplicated or filtered');
  assert.equal(isKnown('bogus'), false, 'the loader kept a name the registry lacks');
},
});

// The recording verb is the one a merge depends on, so a profile that hid it would leave the gate
// with no step to run: it is in the registry every profile is judged against.


cases("a file outside the closed shape is a typed refusal, never a profile (+2)", {
  "a file outside the closed shape is a typed refusal, never a profile": () => {
  const valid = { version: 1, name: 'default', verbs: ['check'] };
  const cases = [
    ['not JSON', '{', /not valid JSON/],
    ['not an object', '[]', /must contain a JSON object/],
    ['no version', JSON.stringify({ name: 'default', verbs: [] }), /must declare version 1/],
    ['another version', JSON.stringify({ ...valid, version: 2 }), /must declare version 1/],
    ['an unknown key', JSON.stringify({ ...valid, lane: 'heavy' }), /unknown key lane/],
    ['a name that is not the file\'s', JSON.stringify({ ...valid, name: 'strict' }), /not its own base name/],
    ['no verbs array', JSON.stringify({ version: 1, name: 'default' }), /no verbs array/],
    ['a non-string verb', JSON.stringify({ ...valid, verbs: ['check', 3] }), /non-string verb at verbs\[1\]/],
  ];
  for (const [label, text, reason] of cases) {
    const parsed = parseProfile(text, DEFAULT_FILE);
    assert.equal(parsed.ok, false, `${label} is refused`);
    assert.match(parsed.reason, reason, label);
    assert.equal(parsed.profile, undefined, `${label} yields no profile`);
  }
},
  "resolveProfile applies the flag, then the configuration key, then the expanded fallback": () => {
  const fromFlag = resolveProfile({ flag: 'strict', config: { profile: 'default' }, files: FILES });
  assert.deepEqual(fromFlag, { name: 'strict', source: 'flag', profile: FILES.strict });

  const fromConfig = resolveProfile({ config: { profile: 'strict' }, files: FILES });
  assert.deepEqual(fromConfig, { name: 'strict', source: 'config', profile: FILES.strict });

  const fromFallback = resolveProfile({ files: FILES });
  assert.deepEqual(
    fromFallback,
    { name: PROFILE_FALLBACK, source: 'default', profile: FILES.expanded },
    'the fallback is expanded, not the human surface',
  );

  const empty = resolveProfile({ flag: '', config: { profile: '' }, files: FILES });
  assert.equal(empty.name, PROFILE_FALLBACK, 'an empty string counts as absent at either level');
  assert.equal(empty.source, 'default');
},
  "a name matching no parsed profile is reported, and nothing is read to answer it": () => {
  const missing = resolveProfile({ flag: 'ghost', config: { profile: 'strict' }, files: FILES });
  assert.deepEqual(missing, { name: 'ghost', source: 'flag', profile: null });

  // The loader holds no filesystem handle at all, so a call with no files answers from the fallback
  // name rather than reaching for `.speclevel/profiles/` to find `expanded`.
  assert.deepEqual(resolveProfile({}), { name: PROFILE_FALLBACK, source: 'default', profile: null });
},
});

const FILES = Object.freeze({
  default: Object.freeze({ version: 1, name: 'default', verbs: ['check'] }),
  expanded: Object.freeze({ version: 1, name: 'expanded', verbs: ['check', 'schema'] }),
  strict: Object.freeze({ version: 1, name: 'strict', verbs: ['check', 'go'] }),
});
