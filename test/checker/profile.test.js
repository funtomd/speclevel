// The profile findings: what a declared profile promises against the dispatcher's table
// (contracts/data-files.md, "### Profile file" and the profile rows of "## Errors"). Pure: texts in,
// findings out, so every case is an in-memory object and nothing is read from disk.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';

import { checkProfiles } from '../../src/checker/profile.js';
import { verbs } from '../../src/verbs.js';

const DIR = '.speclevel/profiles';

const at = (name) => `${DIR}/${name}.json`;
const codes = (findings) => findings.map((finding) => finding.code);
const pick = (findings, code) => findings.filter((finding) => finding.code === code);

function entry(name, listed, body = {}) {
  return { file: at(name), text: JSON.stringify({ version: 1, name, verbs: listed, ...body }) };
}

cases("a set whose union is the registry and that names a default reports nothing (+2)", {
  "a set whose union is the registry and that names a default reports nothing": () => {
  const half = Math.ceil(verbs.length / 2);
  const findings = checkProfiles({
    profiles: [entry('default', verbs.slice(0, half)), entry('expanded', verbs.slice(half))],
  });
  assert.deepEqual(findings, []);
},
  "no declared profile file reports nothing, so a project without the data stays clean": () => {
  assert.deepEqual(checkProfiles(), []);
  assert.deepEqual(checkProfiles({ profiles: [] }), []);
},
  "a refused profile is PROFILE_INVALID at critical and never throws": () => {
  const cases = [
    ['not JSON', '{'],
    ['an array', '[]'],
    ['no verbs array', JSON.stringify({ version: 1, name: 'default' })],
    ['a name that is not the file\'s', JSON.stringify({ version: 1, name: 'strict', verbs: [] })],
    ['a non-string verb', JSON.stringify({ version: 1, name: 'default', verbs: [1] })],
  ];
  for (const [label, text] of cases) {
    const findings = pick(checkProfiles({ registry: [], profiles: [{ file: at('default'), text }] }), 'PROFILE_INVALID');
    assert.equal(findings.length, 1, label);
    assert.equal(findings[0].severity, 'critical', label);
    assert.equal(findings[0].file, at('default'), label);
    assert.equal(findings[0].line, null, label);
  }
},
});



cases("an absent version is PROFILE_INVALID while a declared version other than 1 is PROFILE_VERSION (+2)", {
  "an absent version is PROFILE_INVALID while a declared version other than 1 is PROFILE_VERSION": () => {
  const read = (body) => checkProfiles({ registry: [], profiles: [{ file: at('default'), text: JSON.stringify(body) }] });
  const absent = read({ name: 'default', verbs: [] });
  const wrong = read({ version: 2, name: 'default', verbs: [] });

  assert.deepEqual(codes(absent), ['PROFILE_MISSING_DEFAULT', 'PROFILE_INVALID']);
  assert.deepEqual(codes(wrong), ['PROFILE_MISSING_DEFAULT', 'PROFILE_VERSION'], 'one defect, one code');
  const [version] = pick(wrong, 'PROFILE_VERSION');
  assert.equal(version.severity, 'critical');
  assert.equal(version.file, at('default'));
  assert.match(version.message, /2/);
},
  "an unknown verb is critical in every profile that lists it, once per profile": () => {
  const findings = checkProfiles({
    registry: ['check'],
    profiles: [entry('default', ['check', 'bogus', 'bogus']), entry('other', ['bogus', 'check'])],
  });
  const unknown = pick(findings, 'PROFILE_UNKNOWN_VERB');

  assert.equal(unknown.length, 2);
  assert.deepEqual(unknown.map((finding) => finding.file), [at('default'), at('other')]);
  assert.deepEqual(unknown.map((finding) => finding.severity), ['critical', 'critical']);
  assert.match(unknown[0].message, /bogus/);
  assert.match(unknown[0].message, /default/);
},
  "an implemented verb no declared profile lists is PROFILE_UNREACHABLE_VERB at critical": () => {
  const findings = checkProfiles({
    registry: ['init', 'new', 'check', 'status'],
    profiles: [entry('default', ['init', 'new']), entry('client', ['new', 'check']), entry('ci', ['check'])],
  });
  const unreachable = pick(findings, 'PROFILE_UNREACHABLE_VERB');

  assert.deepEqual(codes(findings), ['PROFILE_UNREACHABLE_VERB'], 'the three profiles cover the rest');
  assert.equal(unreachable.length, 1);
  assert.equal(unreachable[0].severity, 'critical');
  assert.equal(unreachable[0].file, DIR);
  assert.equal(unreachable[0].line, null);
  assert.match(unreachable[0].message, /status/);
},
});



cases("a repeated verb is PROFILE_DUP_VERB at warn, and the unknown twin keeps its own finding (+1)", {
  "a repeated verb is PROFILE_DUP_VERB at warn, and the unknown twin keeps its own finding": () => {
  const findings = checkProfiles({
    registry: ['check'],
    profiles: [entry('default', ['check', 'check', 'bogus', 'bogus'])],
  });
  const duplicate = pick(findings, 'PROFILE_DUP_VERB');

  assert.equal(duplicate.length, 2, 'one per repeated name');
  assert.deepEqual(duplicate.map((finding) => finding.severity), ['warn', 'warn']);
  assert.equal(duplicate[0].file, at('default'));
  assert.match(duplicate[0].message, /check 2 times/);
  assert.equal(pick(findings, 'PROFILE_UNKNOWN_VERB').length, 1, 'twice is still one unknown verb');
},
  "a set with no profile named default is PROFILE_MISSING_DEFAULT at critical": () => {
  const findings = checkProfiles({ registry: ['check'], profiles: [entry('strict', ['check'])] });

  assert.deepEqual(codes(findings), ['PROFILE_MISSING_DEFAULT']);
  assert.equal(findings[0].severity, 'critical');
  assert.equal(findings[0].file, DIR);
  assert.equal(findings[0].line, null);
},
});
