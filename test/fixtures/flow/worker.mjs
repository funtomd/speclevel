// Fake `worker` role adapter for the flow end-to-end tests.
//
// Environment switches:
//   FLOW_WORKER_MODE=ok|wrong|edit-spec|outside-write-set|residue   failure mode (default ok)
//     ok                commit src/demo.js with a valid answer
//     wrong             commit src/demo.js with a wrong answer (the review rejects it)
//     edit-spec         also edit and commit a file inside the specification directory
//     outside-write-set also commit src/outside.js outside the declared write set
//     residue           leave an untracked file outside the ignored paths
// Commits the change and writes the worker result JSON to SPECLEVEL_RESULT. Reads
// SPECLEVEL_SPEC, SPECLEVEL_ROLE, SPECLEVEL_TASK, SPECLEVEL_ATTEMPT, SPECLEVEL_BASE,
// SPECLEVEL_SESSION and SPECLEVEL_PROMPT_FILE; `argv[2]` is the resumed session id.

import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

if (!process.env.SPECLEVEL_ROLE) process.exit(0);

const root = process.cwd();
const slug = process.env.SPECLEVEL_SPEC;
const attempt = process.env.SPECLEVEL_ATTEMPT || '1';
const mode = process.env.FLOW_WORKER_MODE || 'ok';

function git(args) {
  const result = spawnSync('git', [...args], {
    cwd: root, encoding: 'utf8', windowsHide: true, env: process.env,
  });
  if (result.status !== 0) {
    process.stderr.write(result.stderr || `git ${args.join(' ')} failed\n`);
    process.exit(1);
  }
  return result.stdout.trim();
}

function write(relative, text) {
  const full = path.join(root, ...relative.split('/'));
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text, 'utf8');
}

const content = mode === 'wrong'
  ? `export const answer = 'wrong';\n`
  : `export const answer = 'ok';\nexport const attempt = ${Number(attempt)};\n`;
write('src/demo.js', content);

const toAdd = ['src/demo.js'];

if (mode === 'edit-spec') {
  const intent = path.join(root, 'specs', slug, 'intent.md');
  const existing = readFileSync(intent, 'utf8');
  writeFileSync(intent, `${existing}\n<!-- worker edit -->\n`, 'utf8');
  toAdd.push(`specs/${slug}/intent.md`);
}

if (mode === 'outside-write-set') {
  write('src/outside.js', 'export const outside = true;\n');
  toAdd.push('src/outside.js');
}

git(['add', ...toAdd]);
git(['commit', '-q', '-m', `task ${process.env.SPECLEVEL_TASK || '?'} attempt ${attempt} (${mode})`]);
const commit = git(['rev-parse', 'HEAD']);

if (mode === 'residue') {
  write('worker-residue.tmp', 'left behind\n');
}

mkdirSync(path.dirname(process.env.SPECLEVEL_RESULT), { recursive: true });
writeFileSync(process.env.SPECLEVEL_RESULT, JSON.stringify({
  commit,
  tests: [{ command: 'node -e process.exit(0)', exit: 0 }],
  summary: `worker ${mode} attempt ${attempt}`,
  session: 'ses_worker',
}), 'utf8');
