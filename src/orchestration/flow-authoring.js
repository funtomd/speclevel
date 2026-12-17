// The authoring engine for `flow`: stage walk, human gate, full check, door and text review.
// Every movement is driven by the specification state on disk and a passing guard receipt.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { parseFrontmatter } from '../frontmatter.js';
import {
  artifactOfStage,
  descriptionOf,
  meetsLevel,
  requiredLevel,
  stageCommand,
  stageMode,
  stageState,
  stagesOf,
} from '../stages.js';
import { createEventLog, normalizeGuard } from './flow-events.js';
import { authorStagePrompt, textReviewPrompt } from './flow-prompts.js';
import { runRoleTurn } from './flow-roles.js';
import * as guardLibrary from './guards.js';

// Quality-critical warnings are ordinary warnings for the checker, so a check that reports only
// them still exits 0. The flow grants these three - and only these three - one targeted fix pass
// before finalizing; every other warning stays advisory and finalizes immediately.
export const QUALITY_WARNING_CODES = Object.freeze([
  'CONTRACT_ERROR_NO_CRITERION',
  'SOURCE_CLAUSE_UNCOVERED',
  'EDGE_MATRIX_UNSTATED',
]);

// Closing-critical proof findings are never an accepted authoring state: close and the merge gate
// treat them as critical, so the flow fails the check guard until they resolve.
export const CLOSING_PROOF_CODES = Object.freeze([
  'PROOF_REF_UNRESOLVED',
  'INTENT_CHECK_FILE_MISSING',
  'INTENT_CHECK_TEST_MISSING',
  'INTENT_CHECK_UNNAMED',
]);

const PRIMARY_FILES = ['intent.md', 'requirements.md', 'brief.md'];
const ARTIFACT_FILES = {
  intent: 'intent.md',
  grill: 'grill.md',
  architecture: 'architecture.md',
  contracts: 'contracts/',
  tasks: 'tasks.md',
  brief: 'brief.md',
};

function toPosix(value) {
  return String(value ?? '').replace(/\\/g, '/');
}

function projectRel(root, target) {
  const rel = path.relative(root, target);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) {
    return toPosix(target);
  }
  return toPosix(rel);
}

function defaultGitProbe(root) {
  const run = (args) => {
    try {
      return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    } catch {
      return null;
    }
  };
  return {
    head: () => {
      const out = run(['rev-parse', 'HEAD']);
      return out === null ? null : out.trim();
    },
    status: () => {
      const out = run(['status', '--porcelain', '-uall']);
      if (out === null) {
        return null;
      }
      const paths = [];
      for (const line of out.split(/\r?\n/)) {
        if (line.trim() === '') {
          continue;
        }
        const rest = line.slice(3).trim().replace(/^"|"$/g, '');
        const parts = rest.includes(' -> ') ? rest.split(' -> ') : [rest];
        for (const part of parts) {
          paths.push(toPosix(part));
        }
      }
      return paths;
    },
  };
}

function turnExitOk(turn) {
  if (turn === null || typeof turn !== 'object') {
    return false;
  }
  if (Array.isArray(turn.checks)) {
    const entry = turn.checks.find((item) => item !== null && item !== undefined && item.id === 'turn-exit');
    if (entry !== undefined) {
      return entry.ok === true;
    }
  }
  return turn.ok === true;
}

function failedIds(guard) {
  return (guard?.checks ?? [])
    .filter((entry) => entry !== null && entry !== undefined && entry.ok !== true)
    .map((entry) => entry.id);
}

function parseReportFromJson(payload) {
  if (payload === null || payload === undefined) {
    return null;
  }
  const report = payload.report ?? payload;
  if (report && typeof report === 'object' && report.summary && typeof report.summary === 'object') {
    return report;
  }
  return report && typeof report === 'object' && report.summary !== undefined ? report : null;
}

function criticalOfReport(report) {
  if (report === null || typeof report !== 'object') {
    return null;
  }
  const summary = report.summary;
  if (summary === null || typeof summary !== 'object') {
    return null;
  }
  const critical = summary.critical;
  return Number.isInteger(critical) && critical >= 0 ? critical : null;
}

function extractReport(result) {
  if (result && result.json !== undefined && result.json !== null) {
    const report = parseReportFromJson(result.json);
    if (report !== null) {
      return report;
    }
  }
  const stdout = typeof result?.stdout === 'string' ? result.stdout : '';
  const lines = stdout.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== '');
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    if (!lines[index].startsWith('{')) {
      continue;
    }
    try {
      const report = parseReportFromJson(JSON.parse(lines[index]));
      if (report !== null) {
        return report;
      }
    } catch {
      // not the report line
    }
  }
  const match = /(\d+)\s+critical,\s*(\d+)\s+warn,\s*(\d+)\s+info/.exec(stdout);
  if (match !== null) {
    return { summary: { critical: Number(match[1]), warn: Number(match[2]), info: Number(match[3]) }, checked: [], global: [] };
  }
  return null;
}

function formatFinding(finding, spec) {
  const where = finding?.file !== undefined && finding?.file !== null
    ? `${finding.file}${finding.line !== undefined && finding.line !== null ? `:${finding.line}` : ''}`
    : '';
  return [finding?.severity, finding?.code, where, finding?.message, spec ? `[${spec}]` : '']
    .filter((part) => typeof part === 'string' && part.trim() !== '')
    .join(' ');
}

// The quality-critical warnings of a check report, as `{ finding, spec }` entries. A plain-text
// summary without findings carries no code, so none of those warnings can be classified as
// quality-critical and the pass finalizes immediately.
function qualityWarningsOf(report) {
  const found = [];
  if (report === null || typeof report !== 'object') {
    return found;
  }
  const keep = (finding) => finding !== null && typeof finding === 'object'
    && finding.severity === 'warn'
    && QUALITY_WARNING_CODES.includes(finding.code);
  for (const entry of Array.isArray(report.checked) ? report.checked : []) {
    for (const finding of Array.isArray(entry?.findings) ? entry.findings : []) {
      if (keep(finding)) {
        found.push({ finding, spec: entry?.spec ?? null });
      }
    }
  }
  for (const finding of Array.isArray(report.global) ? report.global : []) {
    if (keep(finding)) {
      found.push({ finding, spec: null });
    }
  }
  return found;
}

function qualityWarningsText(entries) {
  return entries.map(({ finding, spec }) => formatFinding(finding, spec)).join('\n');
}

function closingProofFindingsOf(report) {
  const found = [];
  if (report === null || typeof report !== 'object') {
    return found;
  }
  const collect = (findings) => {
    for (const finding of Array.isArray(findings) ? findings : []) {
      if (finding !== null && typeof finding === 'object' && CLOSING_PROOF_CODES.includes(finding.code)) {
        found.push(finding);
      }
    }
  };
  for (const entry of Array.isArray(report.checked) ? report.checked : []) {
    collect(entry?.findings);
  }
  collect(report.global);
  return found;
}

function findingsText(report, result) {
  const lines = [];
  if (report !== null) {
    for (const entry of Array.isArray(report.checked) ? report.checked : []) {
      for (const finding of Array.isArray(entry?.findings) ? entry.findings : []) {
        lines.push(formatFinding(finding, entry?.spec));
      }
    }
    for (const finding of Array.isArray(report.global) ? report.global : []) {
      lines.push(formatFinding(finding, null));
    }
  }
  if (lines.length === 0) {
    const printed = [result?.stdout, result?.stderr]
      .filter((part) => typeof part === 'string' && part.trim() !== '')
      .join('\n')
      .trim();
    if (printed !== '') {
      lines.push(printed);
    }
  }
  return lines.join('\n');
}

function guardFailureText(guard, turn) {
  const parts = [];
  for (const check of Array.isArray(turn?.checks) ? turn.checks : []) {
    if (check && check.ok !== true && check.reason) {
      parts.push(`${check.id}: ${check.reason}`);
    }
  }
  for (const check of guard?.checks ?? []) {
    if (check && check.ok !== true) {
      parts.push(`${check.id} failed`);
    }
  }
  return parts.length > 0 ? parts.join('\n') : 'guard failed';
}

function highestRoundNumber(text) {
  let highest = 0;
  let fence = null;
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    const fenceMatch = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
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
    const heading = /^##\s+Round\s+(\d+)/.exec(line);
    if (heading !== null) {
      highest = Math.max(highest, Number(heading[1]));
    }
  }
  return highest;
}

function extractRoundBlock(text, number) {
  const lines = String(text ?? '').split(/\r?\n/);
  let start = -1;
  for (let index = 0; index < lines.length; index += 1) {
    const heading = /^##\s+Round\s+(\d+)\b/.exec(lines[index]);
    if (heading !== null && Number(heading[1]) === number) {
      start = index;
      break;
    }
  }
  if (start === -1) {
    return '';
  }
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^##(?:\s|$)/.test(lines[index])) {
      end = index;
      break;
    }
  }
  return lines.slice(start, end).join('\n').trim();
}

function changedDigestPaths(before, after) {
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  return [...keys].filter((key) => (before ?? {})[key] !== (after ?? {})[key]).sort();
}

function gateSettings(config) {
  const raw = config?.humanGate;
  if (raw === 'auto') {
    return { mode: 'auto', reason: '' };
  }
  if (raw === null || raw === undefined || raw === 'required') {
    return { mode: 'required', reason: '' };
  }
  const mode = raw.required === 'auto' || raw.mode === 'auto' ? 'auto' : 'required';
  return { mode, reason: typeof raw.reason === 'string' ? raw.reason.trim() : '' };
}

export async function runAuthoringEngine(options = {}) {
  const { root, slug, lane = 'heavy', config, runId, cli } = options;
  const specDirAbs = options.specDir ?? path.join(root, options.specsDir ?? 'specs', slug);
  const guards = options.guards ?? guardLibrary;
  const runRole = options.runRole ?? runRoleTurn;
  const events = options.events ?? createEventLog({ projectRoot: root, runId });
  const gitProbe = options.git ?? defaultGitProbe(root);
  const specRel = projectRel(root, specDirAbs);
  const ignoredPaths = guards.ignoredPathsFor({
    specDir: specRel,
    configPath: '.speclevel/orchestration.json',
    stateDir: '.speclevel',
  });
  const maxAttempts = Number.isInteger(config?.flow?.maxAttempts) && config.flow.maxAttempts >= 1
    ? config.flow.maxAttempts
    : 3;
  const warningsSetting = config?.flow?.warnings === 'block' ? 'block' : 'record';

  let authorStarted = false;
  let authorSession = null;

  async function probeHead() {
    try {
      const value = await gitProbe.head();
      return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
    } catch {
      return null;
    }
  }

  async function probeStatus() {
    try {
      const value = await gitProbe.status();
      if (!Array.isArray(value)) {
        return { ok: false, paths: [] };
      }
      return { ok: true, paths: value.map((entry) => String(entry)) };
    } catch {
      return { ok: false, paths: [] };
    }
  }

  async function callCli(args) {
    try {
      const result = await cli(args);
      if (result === null || typeof result !== 'object') {
        return { exitCode: 1, stdout: '', stderr: 'cli returned no result' };
      }
      return result;
    } catch (error) {
      return { exitCode: 1, stdout: '', stderr: error instanceof Error ? error.message : String(error) };
    }
  }

  function readPrimary() {
    for (const name of PRIMARY_FILES) {
      const file = path.join(specDirAbs, name);
      if (existsSync(file)) {
        return { file: name, text: readFileSync(file, 'utf8') };
      }
    }
    return { file: PRIMARY_FILES[0], text: '' };
  }

  function statusOf(text) {
    const parsed = parseFrontmatter(text);
    if (!parsed.ok || typeof parsed.fields.status !== 'string') {
      return null;
    }
    const value = parsed.fields.status.trim();
    return value === '' ? null : value;
  }

  function listFiles() {
    const files = [];
    const walk = (dir, rel) => {
      let entries;
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        const childRel = rel === '' ? entry.name : `${rel}/${entry.name}`;
        const childAbs = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(childAbs, childRel);
        } else if (entry.isFile() && !guards.isSpecRuntimeFile(childRel)) {
          files.push({ rel: childRel, abs: childAbs });
        }
      }
    };
    walk(specDirAbs, '');
    files.sort((left, right) => (left.rel < right.rel ? -1 : left.rel > right.rel ? 1 : 0));
    return files;
  }

  function snapshotSpecDir() {
    const map = new Map();
    for (const file of listFiles()) {
      try {
        map.set(file.rel, readFileSync(file.abs));
      } catch {
        // an unreadable file is not part of the snapshot
      }
    }
    return guards.specDirDigest(map);
  }

  function specTextsForReview() {
    const specs = {};
    for (const file of listFiles()) {
      if (file.rel === 'review.md' || !file.rel.endsWith('.md')) {
        continue;
      }
      try {
        specs[file.rel] = readFileSync(file.abs, 'utf8');
      } catch {
        // skipped
      }
    }
    return specs;
  }

  function specGuideTexts() {
    const guide = {};
    for (const file of listFiles()) {
      if (file.rel.startsWith('.') || !file.rel.endsWith('.md')) {
        continue;
      }
      try {
        guide[file.rel] = readFileSync(file.abs, 'utf8');
      } catch {
        // skipped
      }
    }
    return guide;
  }

  function readReviewText() {
    const file = path.join(specDirAbs, 'review.md');
    try {
      return readFileSync(file, 'utf8');
    } catch {
      return '';
    }
  }

  function artifactPathFor(stage) {
    const id = artifactOfStage(lane, stage) ?? stage;
    const file = ARTIFACT_FILES[id] ?? `${id}.md`;
    return `${specRel}/${file}`;
  }

  function specificationArtifactPaths() {
    if (lane === 'light') {
      return [`${specRel}/brief.md`, `${specRel}/tasks.md`];
    }
    const existing = listFiles()
      .filter((file) => file.rel !== 'review.md' && !file.rel.startsWith('.') && !file.rel.startsWith('contracts/') && file.rel.endsWith('.md'))
      .map((file) => `${specRel}/${file.rel}`);
    return existing.length > 0 ? existing : [`${specRel}/${readPrimary().file}`];
  }

  function renderAuthorPrompt({ stage, description, findings = '', artifactPath, artifactPaths }) {
    const primary = readPrimary();
    const parsed = parseFrontmatter(primary.text);
    const source = parsed.ok && typeof parsed.fields.source === 'string' ? parsed.fields.source.trim() : '';
    const existingFiles = listFiles().map((file) => `${specRel}/${file.rel}`);
    const resolvedPaths = Array.isArray(artifactPaths) && artifactPaths.length > 0
      ? artifactPaths
      : (lane === 'light' && stage === 'requirements')
        ? [`${specRel}/brief.md`, `${specRel}/tasks.md`]
        : [artifactPath ?? artifactPathFor(stage)];
    return authorStagePrompt({
      slug,
      lane,
      stage,
      description: description ?? descriptionOf(stage) ?? '',
      artifactPath: artifactPath ?? resolvedPaths[0],
      artifactPaths: resolvedPaths,
      source,
      specGuide: specGuideTexts(),
      existingFiles,
      ...(typeof findings === 'string' && findings.trim() !== '' ? { findings } : {}),
    });
  }

  function logGuard({ step, role, guard, session, durationMs, details = {} }) {
    const parsed = normalizeGuard(guard);
    const line = {
      event: 'guard',
      step,
      role,
      task: undefined,
      ok: parsed.ok,
      checks: parsed.checks,
      session,
      durationMs,
      ...details,
    };
    events.append(line);
  }

  async function authorTurn({ promptText, attempt, stage }) {
    const resume = authorStarted;
    authorStarted = true;
    const head = await probeHead();
    const turn = await runRole({
      projectRoot: root,
      spec: slug,
      role: config.roles.author,
      roleName: 'author',
      promptText,
      attempt,
      task: undefined,
      base: head ?? undefined,
      resume,
      session: resume ? authorSession : undefined,
    });
    authorSession = turn && typeof turn.session === 'string' && turn.session !== '' ? turn.session : null;
    const statusInfo = await probeStatus();
    const scopeOk = statusInfo.ok && guards.residueClean(statusInfo.paths, ignoredPaths).ok;
    const checks = [
      { id: 'turn-exit', ok: turnExitOk(turn) },
      { id: 'author-scope', ok: scopeOk },
    ];
    const guard = guards.receipt(checks);
    events.transition({
      step: 'author',
      role: 'author',
      task: undefined,
      guard,
      event: 'turn_result',
      session: turn?.session ?? undefined,
      durationMs: turn?.durationMs ?? 0,
      details: {
        role: 'author',
        attempt,
        stage,
        exit: turn?.exit ?? null,
        durationMs: turn?.durationMs ?? 0,
        session: turn?.session ?? undefined,
        summary: turn?.result?.summary,
      },
    });
    return { turn, guard };
  }

  async function runStageCheck(stage) {
    const started = Date.now();
    const result = await callCli(['check', '--json', '--stage', stage, slug]);
    const durationMs = Date.now() - started;
    const report = extractReport(result);
    const critical = report !== null ? Number(report.summary?.critical ?? 0) : -1;
    const warnings = report !== null ? Number(report.summary?.warn ?? 0) : -1;
    const primaryAfter = readPrimary();
    const stateAfter = stageState(primaryAfter.text, stage);
    const checks = [
      { id: 'check-exit-zero', ok: result?.exitCode === 0 },
      { id: 'critical-zero', ok: report !== null && critical === 0 },
      guards.warningsPolicy(warnings, warningsSetting),
      { id: 'stage-recorded', ok: stateAfter === 'agent' || stateAfter === 'human' },
    ];
    return {
      result,
      report,
      durationMs,
      critical,
      warnings,
      stateAfter,
      exitCode: result?.exitCode ?? null,
      guard: guards.receipt(checks),
      findings: findingsText(report, result),
    };
  }

  async function runHumanGate({ stage, mode, required }) {
    const gate = gateSettings(config);
    if (gate.mode === 'auto') {
      if (gate.reason === '') {
        const guard = guards.receipt([{ id: 'config-valid', ok: false }]);
        events.transition({
          step: 'human-gate',
          role: 'author',
          guard,
          event: 'human_gate',
          session: authorSession ?? undefined,
          durationMs: 0,
          details: { mode: 'auto', stage },
        });
        return { outcome: 'blocked', reason: 'human-gate:config-valid' };
      }
      const command = `speclevel stage ${slug} ${stage} --human --note "${gate.reason}"`;
      const started = Date.now();
      const result = await callCli(['stage', slug, stage, '--human', '--note', gate.reason]);
      const durationMs = Date.now() - started;
      const stateAfter = stageState(readPrimary().text, stage);
      const checks = [
        { id: 'human-gate-reason', ok: gate.reason !== '' },
        { id: 'turn-exit', ok: result?.exitCode === 0 },
        { id: 'human-gate-recorded', ok: stateAfter === 'human' },
      ];
      const guard = guards.receipt(checks);
      events.transition({
        step: 'human-gate',
        role: 'author',
        guard,
        event: 'human_gate',
        session: authorSession ?? undefined,
        durationMs,
        details: { mode: 'auto', reason: gate.reason, stage, command },
      });
      if (!guard.ok) {
        return { outcome: 'blocked', reason: `human-gate:${failedIds(guard).join(',')}` };
      }
      return null;
    }
    const stateNow = stageState(readPrimary().text, stage);
    const command = stageCommand(slug, stage, stateNow, required, mode, lane);
    const below = !meetsLevel(stateNow, 'human');
    const guard = guards.receipt([
      { id: 'human-gate-required', ok: below && gate.mode === 'required' && command.trim() !== '' },
    ]);
    events.transition({
      step: 'human-gate',
      role: 'author',
      guard,
      event: 'human_gate',
      session: authorSession ?? undefined,
      durationMs: 0,
      details: { mode: 'required', stage, command },
    });
    if (!guard.ok) {
      return { outcome: 'blocked', reason: `human-gate:${failedIds(guard).join(',')}` };
    }
    events.append({ event: 'flow_paused', stage, command });
    return { outcome: 'paused', next: { stage, command } };
  }

  let lastCheck = { valid: false, critical: null };

  function checkStatePart() {
    if (!lastCheck.valid) {
      return 'unknown';
    }
    return lastCheck.critical === 0 ? 'clean' : `critical=${lastCheck.critical}`;
  }

  async function runCheckAllOnce({ attempt = 1 } = {}) {
    const started = Date.now();
    const result = await callCli(['check', slug, '--all']);
    const durationMs = Date.now() - started;
    const report = extractReport(result);
    const criticalValue = criticalOfReport(report);
    const critical = criticalValue === null ? -1 : criticalValue;
    const warnings = report !== null ? Number(report.summary?.warn ?? 0) : -1;
    const closingProofs = closingProofFindingsOf(report);
    const checks = [
      { id: 'check-exit-zero', ok: result?.exitCode === 0 },
      { id: 'critical-zero', ok: criticalValue === 0 },
      { id: 'closing-proof-zero', ok: closingProofs.length === 0 },
      guards.warningsPolicy(warnings, warningsSetting),
    ];
    const guard = guards.receipt(checks);
    lastCheck = { valid: criticalValue !== null, critical: criticalValue };
    logGuard({
      step: 'check-all',
      role: 'author',
      guard,
      session: authorSession ?? undefined,
      durationMs,
      details: { attempt, exit: result?.exitCode ?? null, critical, warnings, closingProofs: closingProofs.length },
    });
    return {
      result,
      report,
      durationMs,
      critical,
      warnings,
      valid: criticalValue !== null,
      guard,
      findings: findingsText(report, result) || guardFailureText(guard, null),
    };
  }

  function checkClean(checked) {
    return checked !== null && checked.valid === true && checked.critical === 0;
  }

  async function runCheckAll() {
    let findings = '';
    let lastFailed = [];
    let qualityFixUsed = false;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      let checked = await runCheckAllOnce({ attempt });
      if (checked.guard.ok) {
        const quality = qualityWarningsOf(checked.report);
        if (quality.length === 0 || qualityFixUsed) {
          return null;
        }
        // Exactly ONE targeted fix pass for quality-critical warnings: edit only the owning cells,
        // sections or criteria the findings name; never rewrite whole artifacts.
        qualityFixUsed = true;
        const promptText = renderAuthorPrompt({
          stage: 'check-all-quality',
          description: 'Targeted fix: edit only the owning cells, sections or criteria named by these quality-critical warnings; never rewrite whole artifacts',
          findings: qualityWarningsText(quality),
          artifactPaths: specificationArtifactPaths(),
        });
        const auth = await authorTurn({ promptText, attempt, stage: 'check-all-quality' });
        const rechecked = await runCheckAllOnce({ attempt });
        if (rechecked.guard.ok) {
          return null;
        }
        checked = rechecked;
        if (!auth.guard.ok) {
          checked.findings = `${checked.findings}\n${guardFailureText(auth.guard, auth.turn)}`.trim();
        }
      }
      lastFailed = failedIds(checked.guard);
      findings = checked.findings;
      if (attempt < maxAttempts) {
        const promptText = renderAuthorPrompt({
          stage: 'check-all',
          description: 'Fix every finding of the full specification check',
          findings,
          artifactPaths: specificationArtifactPaths(),
        });
        const auth = await authorTurn({ promptText, attempt, stage: 'check-all' });
        if (!auth.guard.ok) {
          findings = `${findings}\n${guardFailureText(auth.guard, auth.turn)}`.trim();
        }
      }
    }
    return { outcome: 'blocked', reason: `check-all:${lastFailed.join(',')}` };
  }

  // Stage walk
  const stages = stagesOf(lane);
  for (const stage of stages) {
    const primary = readPrimary();
    const mode = stageMode(primary.text, config?.stages);
    const required = requiredLevel(stage, mode);
    const state = stageState(primary.text, stage);
    if (meetsLevel(state, required)) {
      continue;
    }
    let findings = '';
    let lastFailed = [];
    let lastStep = 'stage-check';
    let passed = false;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const promptText = renderAuthorPrompt({
        stage,
        description: descriptionOf(stage),
        findings: attempt > 1 ? findings : '',
      });
      const auth = await authorTurn({ promptText, attempt, stage });
      if (!auth.guard.ok) {
        lastStep = 'author';
        lastFailed = failedIds(auth.guard);
        findings = guardFailureText(auth.guard, auth.turn);
        continue;
      }
      const checked = await runStageCheck(stage);
      const requiresHuman = required === 'human';
      events.transition({
        step: 'stage-check',
        role: 'author',
        task: undefined,
        guard: checked.guard,
        event: 'stage_checked',
        session: authorSession ?? undefined,
        durationMs: checked.durationMs,
        details: {
          stage,
          exit: checked.exitCode,
          critical: checked.critical,
          warnings: checked.warnings,
          requiresHuman,
        },
      });
      if (checked.guard.ok) {
        passed = true;
        break;
      }
      lastStep = 'stage-check';
      lastFailed = failedIds(checked.guard);
      findings = checked.findings || guardFailureText(checked.guard, null);
    }
    if (!passed) {
      return {
        outcome: 'blocked',
        reason: `${lastStep}:${stage}:${lastFailed.join(',')}`,
      };
    }
    if (required === 'human') {
      const gateOutcome = await runHumanGate({ stage, mode, required });
      if (gateOutcome !== null) {
        return gateOutcome;
      }
    }
  }

  // Full check
  const checkAllOutcome = await runCheckAll();
  if (checkAllOutcome !== null) {
    return checkAllOutcome;
  }

  // Open gate when draft
  const statusBeforeDoor = statusOf(readPrimary().text);
  if (statusBeforeDoor === 'draft') {
    const started = Date.now();
    const result = await callCli(['review', slug]);
    const durationMs = Date.now() - started;
    const statusAfter = statusOf(readPrimary().text);
    const guard = guards.receipt([{ id: 'grilled-recorded', ok: result?.exitCode === 0 && statusAfter === 'grilled' }]);
    events.transition({
      step: 'open-gate',
      role: undefined,
      task: undefined,
      guard,
      event: 'gate_opened',
      session: authorSession ?? undefined,
      durationMs,
      details: {},
    });
    if (!guard.ok) {
      return { outcome: 'blocked', reason: 'open-gate:grilled-recorded' };
    }
  }

  // Text review loop
  let lastRoundBlockers = 'none';
  for (let roundAttempt = 1; roundAttempt <= maxAttempts; roundAttempt += 1) {
    lastRoundBlockers = 'none';
    const reviewBefore = readReviewText();
    guards.parseFlowRounds(reviewBefore);
    const beforeNumber = highestRoundNumber(reviewBefore);
    const roundNumber = beforeNumber + 1;
    for (let tryIndex = 1; tryIndex <= maxAttempts; tryIndex += 1) {
      const promptText = textReviewPrompt({
        slug,
        roundCount: beforeNumber,
        specs: specTextsForReview(),
      });
      const beforeDigest = snapshotSpecDir();
      const headBefore = await probeHead();
      const turn = await runRole({
        projectRoot: root,
        spec: slug,
        role: config.roles.reviewer,
        roleName: 'reviewer',
        promptText,
        attempt: roundAttempt,
        task: undefined,
        base: headBefore ?? undefined,
        resume: false,
        session: undefined,
      });
      const headAfter = await probeHead();
      const statusInfo = await probeStatus();
      const afterDigest = snapshotSpecDir();
      const reviewAfter = readReviewText();
      const parsedAfter = guards.parseFlowRounds(reviewAfter);
      const appended = parsedAfter.rounds.find((round) => round.number === roundNumber)
        ?? parsedAfter.rounds.filter((round) => round.number > beforeNumber)[0]
        ?? null;
      const roundText = appended !== null ? extractRoundBlock(reviewAfter, appended.number) : '';
      const reviewerResult = turn?.result ?? null;
      const reviewerId = typeof reviewerResult?.reviewer === 'string' ? reviewerResult.reviewer.trim() : '';
      const changedSpecPaths = changedDigestPaths(beforeDigest, afterDigest);
      const readonlyOk = headBefore !== null
        && headAfter !== null
        && headBefore === headAfter
        && statusInfo.ok
        && guards.residueClean(statusInfo.paths, ignoredPaths).ok
        && changedSpecPaths.every((file) => file === 'review.md');
      const checks = [
        { id: 'turn-exit', ok: turnExitOk(turn) },
        { id: 'reviewer-readonly', ok: readonlyOk },
        guards.reviewRoundAppended(beforeNumber, reviewAfter, { kind: 'text' }),
        guards.reviewResultMatch(appended, reviewerResult),
        guards.reviewApproved(appended ?? { verdict: null, blockers: null }),
        guards.reviewerDistinct(reviewerId, authorSession ? [authorSession] : []),
      ];
      const guard = guards.receipt(checks);
      const durationMs = turn?.durationMs ?? 0;
      logGuard({
        step: 'text-review',
        role: 'reviewer',
        guard,
        session: turn?.session ?? undefined,
        durationMs,
        details: {
          round: roundNumber,
          attempt: tryIndex,
          verdict: appended?.verdict ?? null,
          blockers: appended?.blockers ?? null,
          reviewer: reviewerId !== '' ? reviewerId : null,
        },
      });
      events.append({
        event: 'turn_result',
        step: 'text-review',
        role: 'reviewer',
        attempt: tryIndex,
        exit: turn?.exit ?? null,
        durationMs,
        session: turn?.session ?? undefined,
        summary: turn?.result?.summary,
        round: roundNumber,
      });
      const crash = !turnExitOk(turn) && appended === null;
      if (crash) {
        if (tryIndex < maxAttempts) {
          continue;
        }
        return { outcome: 'blocked', reason: 'text-review:turn-exit' };
      }
      if (guard.ok) {
        const approvalResult = await callCli(['review', slug, '--scope', '--agreed-by', reviewerId]);
        const fields = parseFrontmatter(readPrimary().text).fields ?? {};
        const approvalChecks = [
          { id: 'turn-exit', ok: approvalResult?.exitCode === 0 },
          guards.approvalRecorded(fields, reviewerId),
        ];
        const approvalGuard = guards.receipt(approvalChecks);
        events.transition({
          step: 'approval',
          role: 'reviewer',
          task: undefined,
          guard: approvalGuard,
          event: 'approval_recorded',
          session: turn?.session ?? undefined,
          durationMs: 0,
          details: { reviewer: reviewerId, round: appended?.number ?? roundNumber },
        });
        if (!approvalGuard.ok) {
          return { outcome: 'blocked', reason: `approval:${failedIds(approvalGuard).join(',')}` };
        }
        return { outcome: 'continue', reviewer: reviewerId };
      }
      if (Number.isInteger(appended?.blockers) && appended.blockers >= 0) {
        lastRoundBlockers = String(appended.blockers);
      }
      let checked = await runCheckAllOnce({ attempt: 1 });
      if (roundAttempt < maxAttempts) {
        const roundBody = roundText !== '' ? roundText : guardFailureText(guard, turn);
        let fixAttempts = 0;
        while (fixAttempts < maxAttempts) {
          fixAttempts += 1;
          const fixParts = [
            roundBody,
            `Blockers: ${lastRoundBlockers}`,
            checked.findings,
          ].filter((part) => typeof part === 'string' && part.trim() !== '');
          const fixPrompt = renderAuthorPrompt({
            stage: 'text-review',
            description: 'Fix the findings of the text review round',
            findings: fixParts.join('\n\n'),
            artifactPaths: specificationArtifactPaths(),
          });
          const auth = await authorTurn({ promptText: fixPrompt, attempt: roundAttempt, stage: 'text-review' });
          checked = await runCheckAllOnce({ attempt: fixAttempts + 1 });
          if (!auth.guard.ok) {
            checked.findings = `${checked.findings}\n${guardFailureText(auth.guard, auth.turn)}`.trim();
          }
          if (checkClean(checked)) {
            break;
          }
        }
        if (!checkClean(checked)) {
          return {
            outcome: 'blocked',
            reason: `text-review:not-approved:blockers=${lastRoundBlockers}:check=${checkStatePart()}`,
          };
        }
        break;
      }
      return {
        outcome: 'blocked',
        reason: `text-review:not-approved:blockers=${lastRoundBlockers}:check=${checkStatePart()}`,
      };
    }
  }
  return {
    outcome: 'blocked',
    reason: `text-review:not-approved:blockers=${lastRoundBlockers}:check=${checkStatePart()}`,
  };
}
