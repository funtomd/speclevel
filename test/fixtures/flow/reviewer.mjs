// Fake `reviewer` role adapter for the flow end-to-end tests.
//
// Environment switches:
//   FLOW_REVIEW_VERDICT=APPROVED|CHANGES REQUESTED|BLOCKED   verdict to return and append (default APPROVED)
//   FLOW_REVIEW_REVIEWER=<id>   reviewer id (default flow-reviewer); set to ses_author or ses_worker to
//                               simulate a self-approved review
//   FLOW_REVIEW_OMIT_ROUND=1    write the result JSON but append no round to review.md
//   FLOW_REVIEW_BASE_MODE=evidence  write the evidence record's pre-claim claimCommit as `- base`
//   FLOW_REVIEW_CRASH_COUNT=<n> with FLOW_REVIEW_COUNTER=<file>  crash the first n invocations
// Appends one flow round to `review.md` in the contract grammar and writes the reviewer result JSON
// to SPECLEVEL_RESULT. Reads SPECLEVEL_SPEC, SPECLEVEL_ROLE, SPECLEVEL_TASK, SPECLEVEL_ATTEMPT,
// SPECLEVEL_BASE and SPECLEVEL_PROMPT_FILE.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

if (!process.env.SPECLEVEL_ROLE) process.exit(0);

const crashCount = Number(process.env.FLOW_REVIEW_CRASH_COUNT || 0);
const counterFile = process.env.FLOW_REVIEW_COUNTER;
if (crashCount > 0 && counterFile) {
  let count = 0;
  try { count = Number(readFileSync(counterFile, 'utf8')) || 0; } catch { count = 0; }
  writeFileSync(counterFile, String(count + 1), 'utf8');
  if (count < crashCount) process.exit(1);
}

const root = process.cwd();
const slug = process.env.SPECLEVEL_SPEC;
const specDir = path.join(root, 'specs', slug);
const task = process.env.SPECLEVEL_TASK;
const isGate = typeof task === 'string' && task !== '';
const reviewer = process.env.FLOW_REVIEW_REVIEWER || 'flow-reviewer';
const verdict = process.env.FLOW_REVIEW_VERDICT || 'APPROVED';
const blockers = verdict === 'APPROVED' ? 0 : 1;
const date = new Date().toISOString().slice(0, 10);

if (process.env.FLOW_REVIEW_OMIT_ROUND !== '1') {
  const reviewFile = path.join(specDir, 'review.md');
  const previous = existsSync(reviewFile) ? readFileSync(reviewFile, 'utf8') : '';
  const numbers = [...previous.matchAll(/^##\s+Round\s+(\d+)\b/gm)].map((match) => Number(match[1]));
  const number = (numbers.length > 0 ? Math.max(...numbers) : 0) + 1;
  const lines = [
    `## Round ${number} — ${date} — ${reviewer}`,
    '',
    `- kind: ${isGate ? 'gate' : 'text'}`,
    `- reviewer: ${reviewer}`,
  ];
  if (isGate) {
    lines.push(`- task: ${task}`);
    let base = process.env.SPECLEVEL_BASE;
    if (process.env.FLOW_REVIEW_BASE_MODE === 'evidence') {
      base = JSON.parse(readFileSync(path.join(specDir, 'evidence', `${task}.json`), 'utf8')).claimCommit;
    }
    lines.push(`- base: ${base}`);
  }
  lines.push(
    '',
    `**Verdict: ${verdict}** · ${blockers} ${blockers === 1 ? 'blocker' : 'blockers'} · mode heavy`,
    '',
  );
  const block = lines.join('\n');
  const text = previous.trim() === ''
    ? block
    : `${previous.endsWith('\n') ? previous : `${previous}\n`}\n${block}`;
  writeFileSync(reviewFile, text, 'utf8');
}

mkdirSync(path.dirname(process.env.SPECLEVEL_RESULT), { recursive: true });
writeFileSync(process.env.SPECLEVEL_RESULT, JSON.stringify({
  verdict,
  blockers,
  reviewer,
  session: 'ses_reviewer',
  summary: `reviewed (${isGate ? 'gate' : 'text'}) with verdict ${verdict}`,
}), 'utf8');
