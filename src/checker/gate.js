// Merge gate: the specifications a diff touched, judged by their own frontmatter.
//
// `check --gate` does not validate the tree. It reads the paths `git diff
// --name-only <base>` reports through the Tree port, keeps the ones that lie
// under the specs root, resolves each to its specification directory and judges
// only those. A gated specification passes when its status is `approved` or
// `shipped` and its `blockers` field is zero; either failure is one `critical`
// finding, so the command's gate rule and its exit code agree.
//
// Pure: the diff arrives through `tree.gitDiff(base)` (or an explicit `changed`
// list a test injects), the frontmatter through `tree.read`, and nothing here
// imports a filesystem module or spawns a process.

import { makeFinding } from '../findings.js';
import { parseFrontmatter } from '../frontmatter.js';

// The two states a merge may land: a shipped specification is already in the
// base, an approved one has passed its gate.
export const GATE_STATES = Object.freeze(['approved', 'shipped']);

function normalize(value) {
  const raw = value === undefined || value === null ? '' : String(value);
  return raw.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
}

function readIfPresent(tree, file) {
  try {
    const text = tree.read(file);
    return typeof text === 'string' ? text : null;
  } catch {
    return null;
  }
}

// The frontmatter values the gate reads. `status` stays the raw value (null when
// the block is missing or unparsable, so it is not one of GATE_STATES);
// `blockers` is a number only when the field is a non-negative integer, because
// a malformed value is a different defect and gates nothing here.
function readLifecycle(tree, dir) {
  const text = readIfPresent(tree, `${dir}/intent.md`);
  const parsed = text === null ? { ok: false, fields: {} } : parseFrontmatter(text);
  const fields = parsed.ok ? parsed.fields : {};
  const status = typeof fields.status === 'string' && fields.status !== '' ? fields.status : null;
  const rawBlockers = typeof fields.blockers === 'string' ? fields.blockers.trim() : '';
  const blockers = /^\d+$/.test(rawBlockers) ? Number.parseInt(rawBlockers, 10) : 0;
  return { status, blockers };
}

/**
 * Judge every specification the diff touched.
 *
 * `changed` bypasses the Tree port's own `gitDiff` (a test passes the path list
 * directly). Returns `{ entries, findings }`, where each entry is
 * `{ dir, status, blockers, findings }` and `findings` is the same objects in
 * one flat list for the caller's summary.
 */
export function checkGate({ tree, base = 'HEAD', specsDir = 'specs', changed } = {}) {
  const root = normalize(specsDir);
  const paths = Array.isArray(changed)
    ? changed
    : tree !== null && tree !== undefined && typeof tree.gitDiff === 'function'
      ? tree.gitDiff(base)
      : [];

  const dirs = new Set();
  for (const raw of paths) {
    const file = normalize(raw);
    if (file === '') {
      continue;
    }
    if (root !== '' && !file.startsWith(`${root}/`)) {
      continue;
    }
    const rest = root === '' ? file : file.slice(root.length + 1);
    const name = rest.split('/')[0];
    if (name === '') {
      continue;
    }
    const dir = root === '' ? name : `${root}/${name}`;
    if (tree !== null && tree !== undefined && typeof tree.isDir === 'function' && !tree.isDir(dir)) {
      continue;
    }
    dirs.add(dir);
  }

  const entries = [];
  for (const dir of [...dirs].sort()) {
    const { status, blockers } = readLifecycle(tree, dir);
    const findings = [];
    if (!GATE_STATES.includes(status)) {
      findings.push(
        makeFinding(
          'GATE_NOT_APPROVED',
          'intent.md',
          null,
          `status "${status === null ? '' : status}" is neither approved nor shipped`,
        ),
      );
    }
    if (blockers > 0) {
      findings.push(
        makeFinding(
          'GATE_OPEN_BLOCKERS',
          'intent.md',
          null,
          `blockers is ${blockers}, so the specification may not merge`,
        ),
      );
    }
    entries.push({ dir, status, blockers, findings });
  }

  const findings = entries.flatMap((entry) => entry.findings);
  return { entries, findings };
}

