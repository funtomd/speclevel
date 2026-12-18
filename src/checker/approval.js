// The approval digest checker: a specification that carries `spec_digest` is bound to the content
// it approved. A mismatch is critical while an approval is claimed; an approved legacy
// specification without the field is a non-blocking warning.

import { makeFinding } from '../findings.js';
import { fieldLine, parseFrontmatter } from '../frontmatter.js';
import { specDigest } from '../spec-digest.js';
import { primaryArtifact } from './discover.js';

const APPROVED_OR_LATER = new Set(['approved', 'in-progress', 'done', 'shipped', 'archived']);

function reopenFix(unit) {
  return `speclevel stage ${unit} requirements --reopen --note "<why>"`;
}

/**
 * The approval-digest findings of one specification directory.
 *
 * `dir` is specification-relative, `files` the `readSpecFiles` result, `tree` the Tree port,
 * `contracts` optional pre-read contract entries (`{ file, text }`) and `unit` the specification
 * name the fix line names. `warnUnbound: false` suppresses `APPROVAL_NOT_BOUND`, for the merge
 * gate whose exit rule fails on any finding and which judges only stale approvals.
 */
export function checkApprovalDigest({
  dir = '', files = null, tree = null, contracts = null, unit = null, warnUnbound = true,
} = {}) {
  const source = files !== null && typeof files === 'object' ? files : {};
  const primary = primaryArtifact(source);
  if (typeof primary.text !== 'string') {
    return [];
  }
  const parsed = parseFrontmatter(primary.text);
  if (!parsed.ok) {
    return [];
  }
  const fields = parsed.fields;
  const status = typeof fields.status === 'string' ? fields.status.trim() : '';
  const declared = typeof fields.spec_digest === 'string' ? fields.spec_digest.trim() : '';
  const slug = typeof unit === 'string' && unit !== '' ? unit : String(dir).split('/').pop() || String(dir);

  if (declared === '') {
    if (warnUnbound && status === 'approved') {
      return [
        makeFinding(
          'APPROVAL_NOT_BOUND',
          primary.file,
          null,
          `status "approved" carries no spec_digest; the approval is not bound to the specification content · run: ${reopenFix(slug)}`,
        ),
      ];
    }
    return [];
  }
  if (!APPROVED_OR_LATER.has(status)) {
    return [];
  }
  const current = specDigest({ dir, tree, files: source, contracts });
  if (current === declared) {
    return [];
  }
  return [
    makeFinding(
      'APPROVAL_STALE',
      primary.file,
      fieldLine(primary.text, 'spec_digest'),
      `spec_digest ${declared} does not match the specification content now (${current}); the specification changed after approval · run: ${reopenFix(slug)}`,
    ),
  ];
}
