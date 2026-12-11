// The profile: a named set of the verbs a process may use, and the one order that chooses it.
//
// A profile is data on disk (`.speclevel/profiles/<name>.json`, `contracts/data-files.md`), but this
// module reads and writes no file and starts no process: it parses the text a reader already read and
// resolves a name against the profiles a caller already parsed. The checker and the CLI therefore
// judge the same bytes once, and every failure is a value a caller can report instead of a throw it
// has to unwrap.
//
// The object set is closed, while the array is left alone: an unknown key is a refusal here, but a
// duplicate name and a name the registry lacks are the checker's findings, so the loader preserves
// both - a loader that deduplicated or filtered would quietly hide the very defect the checker looks
// for.

import path from 'node:path';

export const PROFILE_VERSION = 1;

// A profile is named like a specification: lowercase, digits and inner hyphens, at most 32 characters.
export const PROFILE_NAME = /^[a-z][a-z0-9-]{0,31}$/;

export const PROFILE_DEFAULT = 'default';

// The profile a process falls back to when neither the flag nor the configuration key names one:
// `expanded` lists every implemented verb, so the fallback hides nothing the dispatcher ships.
export const PROFILE_FALLBACK = 'expanded';

const PROFILE_KEYS = Object.freeze(['version', 'name', 'verbs']);

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// The name a file promises to carry: its base name without `.json`.
function baseName(file) {
  const name = path.basename(String(file ?? ''));
  return name.endsWith('.json') ? name.slice(0, -'.json'.length) : name;
}

function refusal(reason) {
  return { ok: false, reason };
}

/**
 * The profile a file's text states, or `{ ok: false, reason }`.
 *
 * The text must be a JSON object whose keys are exactly `version`, `name` and `verbs`, whose `name`
 * equals the file's base name, and whose `verbs` is an array of strings. On success the answer is
 * `{ ok: true, profile }` with the array copied and in the file's order, duplicates included.
 */
export function parseProfile(text, file) {
  const where = file === undefined || file === null ? '<profile>' : String(file);

  let body;
  try {
    body = JSON.parse(String(text));
  } catch {
    return refusal(`${where} is not valid JSON`);
  }
  if (!isObject(body)) {
    return refusal(`${where} must contain a JSON object`);
  }
  if (body.version !== PROFILE_VERSION) {
    return refusal(`${where} must declare version ${PROFILE_VERSION}`);
  }
  for (const key of Object.keys(body)) {
    if (!PROFILE_KEYS.includes(key)) {
      return refusal(`${where} carries the unknown key ${key}`);
    }
  }
  if (typeof body.name !== 'string' || !PROFILE_NAME.test(body.name)) {
    return refusal(`${where} declares a name that is not a profile name`);
  }
  if (body.name !== baseName(where)) {
    return refusal(`${where} declares the name ${body.name}, which is not its own base name`);
  }
  if (!Array.isArray(body.verbs)) {
    return refusal(`${where} declares no verbs array`);
  }
  for (let index = 0; index < body.verbs.length; index += 1) {
    if (typeof body.verbs[index] !== 'string') {
      return refusal(`${where} carries a non-string verb at verbs[${index}]`);
    }
  }

  return {
    ok: true,
    profile: { version: PROFILE_VERSION, name: body.name, verbs: [...body.verbs] },
  };
}

/**
 * The profile in force: the flag, then the `profile` configuration key, then `expanded`.
 *
 * `files` is the already-parsed data - an object keyed by profile name - and is never read from disk:
 * a name matching none of it answers `profile: null`, which is the report of a missing profile rather
 * than an attempt to open one. The answer names the chosen `name` and the `source` that decided it
 * (`flag`, `config` or `default`); an empty string counts as absent at either level.
 */
export function resolveProfile({ flag, config, files } = {}) {
  const parsed = isObject(files) ? files : {};

  let source = 'default';
  let name = PROFILE_FALLBACK;
  if (isObject(config) && typeof config.profile === 'string' && config.profile !== '') {
    source = 'config';
    name = config.profile;
  }
  if (typeof flag === 'string' && flag !== '') {
    source = 'flag';
    name = flag;
  }

  const profile = parsed[name];
  return { name, source, profile: profile === undefined ? null : profile };
}
