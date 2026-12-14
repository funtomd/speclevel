// The bundled lanes and profiles, read the way the tool reads them: the heavy lane requires the whole
// frame set, the light lane its brief and its plan, and the expanded profile every verb of the
// default one. The frame guard is the shipped checker's, proven by dropping one heavy frame record.

import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkSchema } from '../src/checker/schema.js';
import { parseLane } from '../src/schema.js';
import { parseProfile } from '../src/profile.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (...parts) => readFileSync(path.join(ROOT, ...parts), 'utf8');

function lane(name) {
  const parsed = parseLane(read('assets', 'schema', `${name}.yaml`), name);
  assert.equal(parsed.ok, true, `the ${name} lane parsed: ${parsed.error?.message ?? ''}`);
  return parsed.lane;
}

function profile(name) {
  const parsed = parseProfile(read('assets', 'profiles', `${name}.json`), name);
  assert.equal(parsed.ok, true, `the ${name} profile parsed: ${parsed.reason ?? ''}`);
  return parsed.profile;
}

/** The SCHEMA_HEAVY_INCOMPLETE codes the checker reports for a heavy lane text. */
function heavyCodes(text) {
  return checkSchema({ lanes: [{ file: 'heavy.yaml', text }] })
    .map((finding) => finding.code)
    .filter((code) => code === 'SCHEMA_HEAVY_INCOMPLETE');
}

/** The lane text with the record of `id` and its fields removed. */
function withoutRecord(text, id) {
  const lines = text.split('\n');
  const at = lines.findIndex((line) => line.trim() === `- id: ${id}`);
  assert.notEqual(at, -1, `the lane carries the ${id} record`);
  let end = at + 1;
  while (end < lines.length && lines[end].trim() !== '' && lines[end].startsWith('    ')) end += 1;
  lines.splice(at, end - at);
  return lines.join('\n');
}

cases("heavy requires every frame artifact, contracts after architecture (+2)", {
  "heavy requires every frame artifact, contracts after architecture": () => {
  const heavy = lane('heavy');
  const at = (id) => heavy.artifacts.findIndex((artifact) => artifact.id === id);

  assert.equal(heavy.lane, 'heavy');
  assert.deepEqual(heavyCodes(read('assets', 'schema', 'heavy.yaml')), []);
  assert.ok(at('contracts') > at('architecture'), 'contracts is declared after architecture');
},
  "light declares exactly its brief and its plan": () => {
  const light = lane('light');

  assert.equal(light.lane, 'light');
  assert.deepEqual(light.artifacts.map((artifact) => artifact.id), ['brief', 'tasks']);
  assert.deepEqual(light.artifacts.map((artifact) => artifact.path), ['brief.md', 'tasks.md']);
  assert.ok(light.artifacts.every((artifact) => artifact.required));
},
  "the frame check reports a heavy lane that dropped one artifact": () => {
  const dropped = withoutRecord(read('assets', 'schema', 'heavy.yaml'), 'review');

  assert.deepEqual(heavyCodes(dropped), ['SCHEMA_HEAVY_INCOMPLETE']);
},
});



test('expanded carries every verb of the default profile', () => {
  const basic = profile('default').verbs;
  const expanded = profile('expanded').verbs;

  for (const verb of basic) assert.ok(expanded.includes(verb), `expanded carries ${verb}`);
});
