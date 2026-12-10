// The profile findings: what each declared profile promises, judged against the dispatcher's table.
//
// Pure: profile texts and the registry in, findings out. Every entry is `{ file, text }` and the text
// goes through `parseProfile` (`src/profile.js`), so the checker and the CLI judge the same bytes with
// the same parser - nothing here reads a file, starts a process or prints (contracts/data-files.md,
// "### Profile file" and the profile rows of "## Errors").
//
// The last two rules judge the set rather than one file: an implemented verb no profile exposes and a
// set without a `default` are defects of the declared whole, so their finding names the directory the
// declared files share instead of a file that is not at fault.

import { makeFinding } from '../findings.js';
import { PROFILE_DEFAULT, PROFILE_VERSION as SUPPORTED_VERSION, parseProfile } from '../profile.js';
import { verbs } from '../verbs.js';

// The version the text declares, or `undefined` when it is not JSON, not an object, or declares none.
// The loader answers that whole class with one refusal, and only a declared version other than 1 is
// `PROFILE_VERSION`: an absent one is `PROFILE_INVALID`, so one defect keeps exactly one code.
function declaredVersion(text) {
  let body;
  try {
    body = JSON.parse(String(text));
  } catch {
    return undefined;
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return undefined;
  }
  return Object.hasOwn(body, 'version') ? body.version : undefined;
}

// The directory the declared files share, taken from the input so the checker makes up no path of
// its own: a set-level finding names the set, and the shortest path sorts first for a stable answer.
function setDirectory(files) {
  const paths = files.map((entry) => (typeof entry.file === 'string' ? entry.file : '')).sort();
  const first = paths[0];
  const cut = first.lastIndexOf('/');
  return cut === -1 ? '' : first.slice(0, cut);
}

function compareFindings(a, b) {
  if (a.file !== b.file) {
    return a.file < b.file ? -1 : 1;
  }
  return a.code < b.code ? -1 : a.code > b.code ? 1 : 0;
}

/**
 * The findings of a declared profile set.
 *
 * `profiles` is one `{ file, text }` per profile file, and `registry` the implemented verbs, defaulting
 * to the dispatcher's table (`src/verbs.js`). An absent or empty set reports nothing: a project that
 * declared no profile made no promise to break.
 *
 * The loader's refusal becomes a finding instead of an exception - `PROFILE_VERSION` when the only
 * defect is a declared version other than 1, `PROFILE_INVALID` otherwise. A duplicate verb is reported
 * once per repeated name, and an unknown verb once per profile that lists it, whatever its count.
 */
export function checkProfiles({ profiles, registry = verbs } = {}) {
  const files = Array.isArray(profiles)
    ? profiles.filter((entry) => entry !== null && typeof entry === 'object')
    : [];
  if (files.length === 0) {
    return [];
  }

  const implemented = new Set(registry);
  const findings = [];
  const reachable = new Set();
  let hasDefault = false;

  for (const entry of files) {
    const file = typeof entry.file === 'string' ? entry.file : '';
    const parsed = parseProfile(entry.text, file);
    if (!parsed.ok) {
      const version = declaredVersion(entry.text);
      const wrongVersion = version !== undefined && version !== SUPPORTED_VERSION;
      findings.push(
        makeFinding(
          wrongVersion ? 'PROFILE_VERSION' : 'PROFILE_INVALID',
          file,
          null,
          wrongVersion
            ? `${file} declares version ${JSON.stringify(version)}, must be ${SUPPORTED_VERSION}`
            : parsed.reason,
        ),
      );
      continue;
    }

    const { name, verbs: listed } = parsed.profile;
    if (name === PROFILE_DEFAULT) {
      hasDefault = true;
    }
    const counts = new Map();
    for (const verb of listed) {
      reachable.add(verb);
      counts.set(verb, (counts.get(verb) ?? 0) + 1);
    }
    for (const [verb, count] of counts) {
      if (!implemented.has(verb)) {
        findings.push(
          makeFinding(
            'PROFILE_UNKNOWN_VERB',
            file,
            null,
            `profile ${name} exposes ${verb}, which the dispatcher does not implement`,
          ),
        );
      }
      if (count > 1) {
        findings.push(
          makeFinding('PROFILE_DUP_VERB', file, null, `profile ${name} lists ${verb} ${count} times`),
        );
      }
    }
  }

  if (!hasDefault) {
    findings.push(
      makeFinding(
        'PROFILE_MISSING_DEFAULT',
        setDirectory(files),
        null,
        `no declared profile is named ${PROFILE_DEFAULT}`,
      ),
    );
  }
  for (const verb of implemented) {
    if (!reachable.has(verb)) {
      findings.push(
        makeFinding(
          'PROFILE_UNREACHABLE_VERB',
          setDirectory(files),
          null,
          `no declared profile exposes ${verb}, so the command is invisible`,
        ),
      );
    }
  }

  findings.sort(compareFindings);
  return findings;
}
