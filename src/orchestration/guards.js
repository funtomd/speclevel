// Pure guard library for the flow harness: no filesystem and no process access.
// Every function takes measured facts and returns checks or booleans.

import { createHash } from 'node:crypto';

import { parseRounds } from '../checker/review.js';
import { splitCommandString } from './config.js';

export const checkIds = Object.freeze([
  'config-valid',
  'source-present',
  'spec-created',
  'turn-exit',
  'author-scope',
  'check-exit-zero',
  'critical-zero',
  'warnings-policy',
  'stage-recorded',
  'human-gate-required',
  'human-gate-reason',
  'human-gate-recorded',
  'grilled-recorded',
  'session-continuity',
  'spec-dir-untouched',
  'residue-clean',
  'reviewer-readonly',
  'review-round-appended',
  'review-result-match',
  'review-approved',
  'independent-review',
  'approval-fresh',
  'reviewer-distinct',
  'approval-recorded',
  'task-write-set-valid',
  'verify-declared',
  'closing-verify-declared',
  'closing-verify-green',
  'dependencies-done',
  'verify-base-green',
  'verify-same-command',
  'verify-after-green',
  'output-hash',
  'claim-recorded',
  'commit-advanced',
  'write-set-subset',
  'forbidden-path-clean',
  'outputs-present',
  'evidence-present',
  'done-marker',
  'start-recorded',
  'close-recorded',
  'receipt-missing',
]);

export function receipt(checks) {
  const list = Array.isArray(checks) ? checks : [];
  return { ok: list.length > 0 && list.every((entry) => entry !== null && entry !== undefined && entry.ok === true), checks: list };
}

export function missingReceipt() {
  return { ok: false, checks: [{ id: 'receipt-missing', ok: false }] };
}

export function normalisePath(value) {
  let text = String(value ?? '').trim().replace(/\\/g, '/');
  if (text === '') {
    return '';
  }
  const absolute = text.startsWith('/');
  const directory = text.endsWith('/');
  const parts = [];
  for (const part of text.split('/')) {
    if (part === '' || part === '.') {
      continue;
    }
    if (part === '..') {
      if (parts.length > 0 && parts[parts.length - 1] !== '..') {
        parts.pop();
      } else if (!absolute) {
        parts.push('..');
      }
      continue;
    }
    parts.push(part);
  }
  let result = parts.join('/');
  if (absolute) {
    result = `/${result}`;
  }
  if (directory && result !== '' && result !== '/') {
    result = `${result}/`;
  }
  return result;
}

function listOf(value) {
  if (Array.isArray(value)) {
    return value;
  }
  if (typeof value === 'string') {
    return value.split(',');
  }
  return [];
}

function cleanPathEntry(value) {
  return normalisePath(String(value ?? '').trim().replace(/^`|`$/g, '').trim());
}

export function declaredWriteSet(task) {
  const set = new Set();
  for (const group of [task?.files, task?.outputs, task?.modifies]) {
    for (const entry of listOf(group)) {
      const path = cleanPathEntry(entry);
      if (path !== '') {
        set.add(path);
      }
    }
  }
  return [...set].sort();
}

function dirKey(value) {
  return normalisePath(value).replace(/\/+$/, '');
}

function isWithin(path, dir) {
  const base = dirKey(dir);
  if (base === '' || path === '') {
    return false;
  }
  const key = normalisePath(path).replace(/\/+$/, '');
  return key === base || key.startsWith(`${base}/`);
}

function forbiddenDirs(context) {
  const ctx = typeof context === 'string' ? { specDir: context } : (context ?? {});
  const dirs = [];
  let specDir = ctx.specDir ?? ctx.specificationDir ?? ctx.currentSpecDir ?? null;
  if (specDir === null && ctx.slug !== undefined) {
    const root = ctx.specsDir ?? ctx.specRoot ?? ctx.specificationRoot;
    if (root !== undefined) {
      specDir = `${String(root).replace(/\/+$/, '')}/${ctx.slug}`;
    }
  }
  if (specDir !== null && dirKey(specDir) !== '') {
    dirs.push({ label: 'the current specification directory', dir: specDir });
  }
  dirs.push({ label: 'the state directory', dir: ctx.stateDir ?? '.speclevel' });
  dirs.push({ label: 'the git metadata directory', dir: ctx.gitDir ?? '.git' });
  return dirs;
}

export function forbiddenPathReason(path, context) {
  const key = normalisePath(path);
  if (key === '') {
    return null;
  }
  for (const entry of forbiddenDirs(context)) {
    if (isWithin(key, entry.dir)) {
      return `${path} is under ${entry.label} (${entry.dir})`;
    }
  }
  return null;
}

export function validateTaskWriteSet(task, context) {
  const declared = declaredWriteSet(task);
  const forbidden = declared.some((path) => forbiddenPathReason(path, context) !== null);
  return [{ id: 'task-write-set-valid', ok: declared.length > 0 && !forbidden }];
}

export function argvOfVerify(text) {
  const value = String(text ?? '').trim();
  return value === '' ? [] : splitCommandString(value, 'verify');
}

export function validateVerifyDeclaration(task) {
  const text = task?.verify ?? task?._Verify ?? '';
  return [{ id: 'verify-declared', ok: argvOfVerify(text).length > 0 }];
}

export function outputHash(stdout, stderr) {
  return createHash('sha256')
    .update(String(stdout ?? ''), 'utf8')
    .update('\n', 'utf8')
    .update(String(stderr ?? ''), 'utf8')
    .digest('hex');
}

// The runtime bookkeeping files every run writes at the specification root (`RUN_FILES` in
// src/history.js). They say what the last run did, never what the specification says, so a snapshot
// or digest that includes them would see every read-only call as an edit.
const SPEC_RUNTIME_FILES = new Set(['.run.json', '.run.jsonl']);

export function isSpecRuntimeFile(relPath) {
  return SPEC_RUNTIME_FILES.has(normalisePath(relPath));
}

// Accepts a Map, a plain object or an array of [path, content] entries; content is a UTF-8 string
// or bytes (Buffer, Uint8Array). Returns a plain object sorted by relative path.
export function specDirDigest(files) {
  const entries = [];
  if (files instanceof Map) {
    entries.push(...files.entries());
  } else if (Array.isArray(files)) {
    entries.push(...files);
  } else if (files !== null && typeof files === 'object') {
    entries.push(...Object.entries(files));
  }
  const snapshot = {};
  const normalised = [];
  for (const entry of entries) {
    if (!Array.isArray(entry) || entry.length < 2) {
      continue;
    }
    const key = normalisePath(entry[0]);
    if (key === '' || isSpecRuntimeFile(key)) {
      continue;
    }
    const hash = createHash('sha256');
    const content = entry[1];
    if (content instanceof Uint8Array) {
      hash.update(content);
    } else {
      hash.update(Buffer.from(String(content ?? ''), 'utf8'));
    }
    normalised.push([key, hash.digest('hex')]);
  }
  normalised.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  for (const [key, value] of normalised) {
    snapshot[key] = value;
  }
  return snapshot;
}

const FIELD_NAMES = ['kind', 'reviewer', 'task', 'base'];
const FIELD_LINE = /^\s*-\s*([A-Za-z_]+):\s*(.*)$/;
const ROUND_HEADING = /^##\s+Round\s+(\d+)(.*)$/;
const HEADING_STOP = /^##(?:\s|$)/;
const FENCE = /^\s{0,3}(`{3,}|~{3,})/;
const VERDICTS = ['APPROVED', 'CHANGES REQUESTED', 'BLOCKED'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const BASE_RE = /^[0-9a-f]{7,40}$/;

function stripCr(line) {
  return line.endsWith('\r') ? line.slice(0, -1) : line;
}

function isNonFlowKind(kind) {
  return /^(?:stage|human|reopen):.+$/.test(kind) || kind === 'close';
}

function parseRoundHeading(match) {
  const number = Number(match[1]);
  const rest = match[2].trim().replace(/^—\s*/, '');
  const parts = rest === '' ? [] : rest.split(/\s+—\s+/);
  const date = parts[0] !== undefined && parts[0].trim() !== '' ? parts[0].trim() : null;
  const agent = parts[1] !== undefined && parts[1].trim() !== '' ? parts[1].trim() : null;
  return { number, date, agent };
}

function parseVerdictLine(line) {
  const body = line.trim();
  const head = /^\*\*Verdict:\s*([^*]+?)\*\*(.*)$/.exec(body);
  if (head === null) {
    return { ok: false, problem: 'unparsable verdict line' };
  }
  const verdict = head[1].trim();
  if (!VERDICTS.includes(verdict)) {
    return { ok: false, problem: `invalid verdict "${verdict}"` };
  }
  const rest = head[2].trim();
  const countMatch = /^·\s*(\d+)\s+blockers?\b/.exec(rest);
  if (countMatch === null) {
    return { ok: false, problem: 'unparsable blocker count' };
  }
  return { ok: true, verdict, blockers: Number(countMatch[1]) };
}

export function parseFlowRounds(text) {
  const lines = String(text ?? '').split(/\r?\n/).map(stripCr);
  const raw = [];
  let current = null;
  let lastHeading = null;
  let fence = null;
  const pushCurrent = () => {
    if (current !== null) {
      raw.push(current);
      current = null;
    }
  };
  for (const line of lines) {
    const fenceMatch = FENCE.exec(line);
    if (fenceMatch !== null) {
      const marker = fenceMatch[1][0];
      if (fence === null) {
        fence = marker;
      } else if (fence === marker) {
        fence = null;
      }
      continue;
    }
    if (fence !== null) {
      continue;
    }
    const heading = ROUND_HEADING.exec(line);
    if (heading !== null) {
      pushCurrent();
      current = { ...parseRoundHeading(heading), fields: {}, verdictLines: [], sequencePrevious: lastHeading };
      lastHeading = current.number;
      continue;
    }
    if (HEADING_STOP.test(line)) {
      pushCurrent();
      continue;
    }
    if (current !== null) {
      const field = FIELD_LINE.exec(line);
      if (field !== null && FIELD_NAMES.includes(field[1])) {
        const name = field[1];
        if (!current.fields[name]) {
          current.fields[name] = [];
        }
        current.fields[name].push(field[2].trim());
        continue;
      }
      if (/^\s*\*\*Verdict:/.test(line)) {
        current.verdictLines.push(line);
      }
    }
  }
  pushCurrent();

  const rounds = [];
  const problems = [];
  for (const entry of raw) {
    const kindValues = entry.fields.kind ?? [];
    if (kindValues.length === 0) {
      problems.push(`round ${entry.number}: missing kind`);
      continue;
    }
    const kind = kindValues[0];
    if (isNonFlowKind(kind)) {
      continue;
    }
    if (kind !== 'text' && kind !== 'gate') {
      problems.push(`round ${entry.number}: unsupported kind "${kind}"`);
      continue;
    }
    const problemFor = (message) => problems.push(`round ${entry.number}: ${message}`);

    const expected = entry.sequencePrevious === null ? 1 : entry.sequencePrevious + 1;
    if (entry.number !== expected) {
      problemFor(`out of sequence (expected ${expected})`);
    }
    if (entry.date === null || !DATE_RE.test(entry.date)) {
      problemFor('missing or invalid date');
    }
    if (entry.agent === null) {
      problemFor('missing heading agent');
    }

    for (const name of ['kind', 'reviewer', ...(kind === 'gate' ? ['task', 'base'] : [])]) {
      const values = entry.fields[name] ?? [];
      if (values.length === 0 || (values.length === 1 && values[0] === '')) {
        problemFor(`missing ${name}`);
      }
    }
    for (const name of FIELD_NAMES) {
      if ((entry.fields[name] ?? []).length > 1) {
        problemFor(`duplicate ${name}`);
      }
    }

    const reviewerValues = entry.fields.reviewer ?? [];
    const reviewer = reviewerValues.length > 0 && reviewerValues[0] !== '' ? reviewerValues[0] : null;
    const taskValues = entry.fields.task ?? [];
    let task = null;
    if (taskValues.length > 0 && taskValues[0] !== '') {
      if (/^\d+$/.test(taskValues[0])) {
        task = Number(taskValues[0]);
      } else if (kind === 'gate') {
        problemFor(`invalid task "${taskValues[0]}"`);
      }
    }
    const baseValues = entry.fields.base ?? [];
    let base = baseValues.length > 0 && baseValues[0] !== '' ? baseValues[0] : null;
    if (base !== null && kind === 'gate' && !BASE_RE.test(base)) {
      problemFor(`invalid base "${base}"`);
      base = null;
    }

    if (entry.verdictLines.length === 0) {
      problemFor('missing verdict line');
    } else if (entry.verdictLines.length > 1) {
      problemFor('duplicate verdict line');
    }
    let verdict = null;
    let blockers = null;
    if (entry.verdictLines.length > 0) {
      const parsedVerdict = parseVerdictLine(entry.verdictLines[0]);
      if (!parsedVerdict.ok) {
        problemFor(parsedVerdict.problem);
      } else {
        verdict = parsedVerdict.verdict;
        blockers = parsedVerdict.blockers;
        if (verdict === 'APPROVED' && blockers !== 0) {
          problemFor('APPROVED with non-zero blockers');
        }
      }
    }

    rounds.push({
      number: entry.number,
      date: entry.date,
      agent: entry.agent,
      kind,
      reviewer,
      task,
      base,
      verdict,
      blockers,
    });
  }
  return { rounds, problems };
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function optionalSessionOk(value) {
  return value === undefined || (typeof value === 'string' && value.trim() !== '');
}

function nonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== '';
}

export function validateAuthorResult(result) {
  if (!isPlainObject(result)) {
    return false;
  }
  return nonEmptyString(result.summary) && optionalSessionOk(result.session);
}

export function validateWorkerResult(result) {
  if (!isPlainObject(result)) {
    return false;
  }
  if (typeof result.commit !== 'string' || !/^[0-9a-f]{7,40}$/.test(result.commit)) {
    return false;
  }
  if (!Array.isArray(result.tests) || !result.tests.every((entry) => isPlainObject(entry)
    && nonEmptyString(entry.command) && entry.exit === 0)) {
    return false;
  }
  return nonEmptyString(result.summary) && optionalSessionOk(result.session);
}

// The blocker count of a valid reviewer result, or null when its shape is invalid. The legacy flow
// shape carries `blockers`; the V4 execution contract carries `findings` and derives the count from
// severity `blocker`. Both must satisfy the verdict consistency rules.
function reviewerBlockerCount(result) {
  if (!isPlainObject(result) || !VERDICTS.includes(result.verdict)) {
    return null;
  }
  let explicit = null;
  if (result.blockers !== undefined) {
    if (!Number.isInteger(result.blockers) || result.blockers < 0) {
      return null;
    }
    explicit = result.blockers;
  }
  let findings = null;
  if (result.findings !== undefined) {
    if (!Array.isArray(result.findings) || !result.findings.every(isPlainObject)) {
      return null;
    }
    findings = result.findings;
  }
  if (explicit === null && findings === null) {
    return null;
  }
  const blockerFindings = findings === null
    ? null
    : findings.filter((entry) => entry.severity === 'blocker').length;
  const blockers = explicit === null ? blockerFindings : explicit;
  if (result.verdict === 'APPROVED'
    && ((blockerFindings !== null && blockerFindings > 0) || blockers > 0)) {
    return null;
  }
  if (result.verdict === 'CHANGES REQUESTED'
    && blockers === 0
    && !(findings !== null && findings.length > 0)) {
    return null;
  }
  return blockers;
}

export function validateReviewerResult(result) {
  if (!isPlainObject(result)) {
    return false;
  }
  if (!nonEmptyString(result.reviewer) || !nonEmptyString(result.summary)) {
    return false;
  }
  if (!optionalSessionOk(result.session)) {
    return false;
  }
  return reviewerBlockerCount(result) !== null;
}

function check(id, ok) {
  return { id, ok: ok === true };
}

function coversPath(declaredEntry, path) {
  const entry = normalisePath(declaredEntry);
  const key = normalisePath(path);
  if (entry === '' || key === '') {
    return false;
  }
  if (entry.endsWith('/')) {
    return key.startsWith(entry) || key === entry.slice(0, -1);
  }
  return key === entry || key.startsWith(`${entry}/`);
}

export function writeSetSubset(changedPaths, declared) {
  const changed = Array.isArray(changedPaths) ? changedPaths.map(normalisePath).filter((p) => p !== '') : [];
  const allowed = Array.isArray(declared) ? declared : declaredWriteSet(declared);
  const ok = changed.length > 0 && changed.every((path) => allowed.some((entry) => coversPath(entry, path)));
  return check('write-set-subset', ok);
}

export function forbiddenPathClean(changedPaths, context) {
  const changed = Array.isArray(changedPaths) ? changedPaths : [];
  return check('forbidden-path-clean', changed.every((path) => forbiddenPathReason(path, context) === null));
}

export function outputsPresent(outputs, existingPaths) {
  const declared = Array.isArray(outputs) ? outputs.map(normalisePath).filter((p) => p !== '') : [];
  const present = new Set((Array.isArray(existingPaths) ? existingPaths : []).map(normalisePath).filter((p) => p !== ''));
  return check('outputs-present', declared.every((path) => present.has(path)));
}

export function ignoredPathsFor(context) {
  const ctx = context ?? {};
  const list = [];
  if (ctx.specDir !== undefined) {
    list.push(normalisePath(`${String(ctx.specDir).replace(/\/+$/, '')}/`));
  } else if (ctx.specsDir !== undefined && ctx.slug !== undefined) {
    list.push(normalisePath(`${String(ctx.specsDir).replace(/\/+$/, '')}/${ctx.slug}/`));
  }
  if (ctx.configPath !== undefined) {
    list.push(normalisePath(ctx.configPath));
  }
  const stateDir = String(ctx.stateDir ?? '.speclevel').replace(/\/+$/, '');
  list.push(normalisePath(`${stateDir}/runs/`));
  list.push(normalisePath(`${stateDir}/history.jsonl`));
  return list;
}

function isIgnored(path, ignored) {
  return ignored.some((entry) => coversPath(entry, path));
}

export function residueClean(residuePaths, ignoredPaths) {
  const residue = Array.isArray(residuePaths) ? residuePaths : [];
  const ignored = Array.isArray(ignoredPaths) ? ignoredPaths : [];
  return check('residue-clean', residue.every((path) => isIgnored(path, ignored)));
}

function digestEntries(digest) {
  if (digest instanceof Map) {
    return [...digest.entries()].map(([key, value]) => [normalisePath(key), value]);
  }
  if (isPlainObject(digest)) {
    return Object.entries(digest).map(([key, value]) => [normalisePath(key), value]);
  }
  return [];
}

export function specDirUntouched(before, after) {
  const left = digestEntries(before);
  const right = digestEntries(after);
  if (left.length !== right.length) {
    return check('spec-dir-untouched', false);
  }
  const map = new Map(left);
  return check('spec-dir-untouched', right.every(([key, value]) => map.has(key) && map.get(key) === value));
}

export function reviewRoundAppended(beforeRoundNumber, text, required = {}) {
  const previous = Number.isInteger(beforeRoundNumber) ? beforeRoundNumber : (Number(beforeRoundNumber) || 0);
  const parsed = parseFlowRounds(text);
  if (parsed.problems.length !== 0) {
    return check('review-round-appended', false);
  }
  const added = parsed.rounds.filter((round) => round.number > previous);
  if (added.length !== 1) {
    return check('review-round-appended', false);
  }
  const round = added[0];
  let ok = round.number === previous + 1;
  if (required.kind !== undefined && round.kind !== required.kind) {
    ok = false;
  }
  if (round.kind === 'gate' && (round.task === null || round.base === null)) {
    ok = false;
  }
  if (required.task !== undefined && round.task !== Number(required.task)) {
    ok = false;
  }
  if (required.base !== undefined && round.base !== required.base) {
    ok = false;
  }
  return check('review-round-appended', ok);
}

export function reviewResultMatch(round, result) {
  const reviewer = result?.reviewer;
  const blockers = reviewerBlockerCount(result);
  const ok = isPlainObject(round) && isPlainObject(result)
    && nonEmptyString(reviewer)
    && blockers !== null
    && round.verdict === result.verdict
    && round.blockers === blockers
    && round.agent === reviewer
    && round.reviewer === reviewer;
  return check('review-result-match', ok);
}

// A specification approved only by `finalize` carries a mechanical APPROVED text round
// (`- mechanical: true`). `exec start` requires an independent APPROVED text round after it: the
// latest APPROVED text round must not be mechanical. No recorded APPROVED round passes (the
// marker exists only on new finalize rounds), and `- mechanical: true` is never read on a stage,
// human, reopen or close round.
export function independentReview(text, options = {}) {
  const requireApproved = options !== null && typeof options === 'object' && options.requireApproved === true;
  const rounds = parseRounds(String(text ?? ''));
  const approved = rounds.filter((round) => {
    if (round.verdict !== 'APPROVED') {
      return false;
    }
    const kind = typeof round.kind === 'string' ? round.kind : '';
    return kind !== 'close' && !/^(stage|human|reopen):/.test(kind);
  });
  const latest = approved.length > 0 ? approved[approved.length - 1] : null;
  const ok = requireApproved
    ? latest !== null && latest.mechanical !== true
    : latest === null || latest.mechanical !== true;
  return check('independent-review', ok);
}

// The approval digest guard: a specification whose primary artifact carries `spec_digest` is fresh
// while the current content digest equals it. A legacy specification with no recorded digest passes
// here (the checker reports the unbound approval as a warning instead).
export function approvalFresh({ declared = null, current = null } = {}) {
  const recorded = typeof declared === 'string' ? declared.trim() : '';
  const computed = typeof current === 'string' ? current.trim() : '';
  return check('approval-fresh', recorded === '' || (computed !== '' && computed === recorded));
}

export function reviewerDistinct(reviewerId, sessions) {
  const id = typeof reviewerId === 'string' ? reviewerId.trim() : '';
  const list = (Array.isArray(sessions) ? sessions : [sessions])
    .filter((entry) => typeof entry === 'string' && entry.trim() !== '')
    .map((entry) => entry.trim());
  return check('reviewer-distinct', id !== '' && !list.includes(id));
}

export function reviewApproved(verdictOrRound, blockers) {
  const verdict = isPlainObject(verdictOrRound) ? verdictOrRound.verdict : verdictOrRound;
  const count = isPlainObject(verdictOrRound) ? verdictOrRound.blockers : blockers;
  return check('review-approved', verdict === 'APPROVED' && count === 0);
}

export function approvalRecorded(frontmatter, reviewerId) {
  const fm = frontmatter ?? {};
  const id = typeof reviewerId === 'string' ? reviewerId.trim() : '';
  const blockersOk = fm.blockers === 0 || fm.blockers === '0';
  const ok = nonEmptyString(id)
    && fm.status === 'approved'
    && fm.verdict === 'APPROVED'
    && blockersOk
    && fm.reviewer === id
    && fm.agreed_by === id;
  return check('approval-recorded', ok);
}

export function evidencePresent(evidence, expected = {}) {
  if (!isPlainObject(evidence)) {
    return check('evidence-present', false);
  }
  const expectedOwner = expected.owner ?? (expected.runId !== undefined ? `flow-${expected.runId}` : null);
  const hasTask = typeof evidence.task === 'string' && /^\d+$/.test(evidence.task);
  const taskOk = expected.task === undefined || evidence.task === String(expected.task);
  const doneAtOk = nonEmptyString(evidence.doneAt) && !Number.isNaN(Date.parse(evidence.doneAt));
  const shapeOk = hasTask
    && nonEmptyString(evidence.owner)
    && typeof evidence.claimedAt === 'string'
    && (evidence.claimCommit === null || typeof evidence.claimCommit === 'string')
    && Array.isArray(evidence.files)
    && evidence.files.every((entry) => typeof entry === 'string')
    && (evidence.commitPaths === undefined
      || (Array.isArray(evidence.commitPaths) && evidence.commitPaths.every((entry) => typeof entry === 'string')));
  const ownerOk = expectedOwner !== null && evidence.owner === expectedOwner;
  let afterDone = true;
  if (expected.doneAt !== undefined && expected.doneAt !== null) {
    const doneTime = Date.parse(expected.doneAt);
    if (Number.isNaN(doneTime) || Date.parse(evidence.doneAt) < doneTime) {
      afterDone = false;
    }
  }
  return check('evidence-present', shapeOk && taskOk && ownerOk && doneAtOk && afterDone);
}

export function warningsPolicy(warningCount, policy = 'record') {
  const account = isPlainObject(warningCount)
    ? (warningCount.warnings ?? warningCount.warning ?? warningCount.count)
    : warningCount;
  const countOk = Number.isInteger(account) && account >= 0;
  const policyOk = policy === 'record' || policy === 'block';
  const ok = countOk && policyOk && (policy === 'record' || account === 0);
  return check('warnings-policy', ok);
}
