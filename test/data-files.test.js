// The bundled lanes and profiles, read the way the tool reads them.
//
// Requirement: the heavy lane requires the whole frame set, the light lane the three artifacts it
// names, and the expanded profile every verb of the default one. The data lives in `assets/`, so a
// test that only asserted the loaders would prove nothing about the shipped files; this one parses
// the files on disk and proves its own frame check by feeding it a lane with one record removed.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { FRAME, parseLane } from '../src/schema.js';
import { parseProfile } from '../src/profile.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const HEAVY = path.join(ROOT, 'assets', 'schema', 'heavy.yaml');
const LIGHT = path.join(ROOT, 'assets', 'schema', 'light.yaml');
const DEFAULT = path.join(ROOT, 'assets', 'profiles', 'default.json');
const EXPANDED = path.join(ROOT, 'assets', 'profiles', 'expanded.json');

const heavierText = readFileSync(HEAVY, 'utf8');

/** The frame ids the lane does not declare as required, in FRAME order. */
function frameGaps(lane) {
  const byId = new Map(lane.artifacts.map((artifact) => [artifact.id, artifact]));
  return FRAME.filter((id) => byId.get(id)?.required !== true);
}

/** The lane text with the record of `id` and its fields removed. */
function dropArtifact(text, id) {
  const lines = text.split('\n');
  const at = lines.findIndex((line) => line.trim() === `- id: ${id}`);
  assert.notEqual(at, -1, `the heavy lane carries the ${id} record`);
  const indent = (line) => line.length - line.trimStart().length;
  let end = at + 1;
  while (end < lines.length && lines[end].trim() !== '' && indent(lines[end]) > 2) end += 1;
  lines.splice(at, end - at);
  return lines.join('\n');
}

function lane(file) {
  const parsed = parseLane(readFileSync(file, 'utf8'), file);
  assert.equal(parsed.ok, true, `the lane parsed: ${parsed.error?.message ?? ''}`);
  return parsed.lane;
}

test('heavy declares every frame artifact as required, contracts after architecture', () => {
  const heavy = lane(HEAVY);

  assert.equal(heavy.lane, 'heavy');
  assert.deepEqual(frameGaps(heavy), []);
  assert.ok(
    heavy.artifacts.findIndex((artifact) => artifact.id === 'contracts') >
      heavy.artifacts.findIndex((artifact) => artifact.id === 'architecture'),
    'contracts is declared after architecture',
  );
});

test('light declares exactly intent, tasks and grill', () => {
  const light = lane(LIGHT);

  assert.equal(light.lane, 'light');
  assert.deepEqual(
    light.artifacts.map((artifact) => artifact.id),
    ['intent', 'tasks', 'grill'],
  );
  assert.ok(light.artifacts.every((artifact) => artifact.required));
});

test('the frame check reports a heavy lane that dropped one artifact', () => {
  const dropped = parseLane(dropArtifact(heavierText, 'review'), HEAVY);

  assert.equal(dropped.ok, true, 'the shortened lane is still a valid lane');
  assert.deepEqual(frameGaps(dropped.lane), ['review']);
});

function profile(file) {
  const parsed = parseProfile(readFileSync(file, 'utf8'), file);
  assert.equal(parsed.ok, true, `the profile parsed: ${parsed.reason ?? ''}`);
  return parsed.profile;
}

test('default lists the human surface and keeps the execution verbs', () => {
  assert.deepEqual(profile(DEFAULT).verbs, [
    'init',
    'new',
    'check',
    'status',
    'start',
    'ship',
    'plan',
    'context',
    'claim',
    'done',
    'release',
  ]);
});

test('expanded carries every default verb plus the five it adds', () => {
  const basic = profile(DEFAULT).verbs;
  const expanded = profile(EXPANDED).verbs;

  assert.deepEqual(
    expanded,
    [...basic, 'raise', 'amend', 'retro', 'baseline', 'schema'],
  );
});
