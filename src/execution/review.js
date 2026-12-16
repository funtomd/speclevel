// Review packets, the durable append-only implementation review artifact, findings.json and
// fix-task proposals for the execution app.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { readSpecGuide, selectContextForRole } from './context.js';
import { writeAtomic } from '../fs-utils.js';

function normalizeFindings(findings) {
  const list = Array.isArray(findings) ? findings : [];
  return list.map((entry, index) => {
    const item = entry !== null && typeof entry === 'object' ? entry : {};
    const line = Number.isInteger(item.line) && item.line >= 0 ? item.line : 0;
    return {
      id: typeof item.id === 'string' && item.id.trim() !== '' ? item.id.trim() : `F${index + 1}`,
      severity: typeof item.severity === 'string' && item.severity !== '' ? item.severity : 'minor',
      file: typeof item.file === 'string' ? item.file : '',
      line,
      message: typeof item.message === 'string' ? item.message : String(item.message ?? ''),
      requirement: typeof item.requirement === 'string' && item.requirement.trim() !== '' ? item.requirement.trim() : null,
    };
  });
}

export function buildFinalReviewPacket({
  specDirAbs, slug, systemPrompt, guide, graph, diff, testsAndChecks,
  changedPaths, ignorePaths, changedFileContents, criteriaChecklist, guardResults,
  maxDiffBytes, maxContentBytes, maxPerFileBytes, maxChangedFiles, maxTestsBytes,
} = {}) {
  const guideValue = guide !== undefined && guide !== null
    ? guide
    : (typeof specDirAbs === 'string' ? readSpecGuide({ specDirAbs }) : {});
  return selectContextForRole({
    role: 'final-reviewer',
    specDirAbs,
    slug,
    systemPrompt,
    guide: guideValue,
    graph,
    diff,
    testsAndChecks,
    changedPaths,
    ignorePaths,
    changedFileContents,
    criteriaChecklist,
    guardResults,
    maxDiffBytes,
    maxContentBytes,
    maxPerFileBytes,
    maxChangedFiles,
    maxTestsBytes,
  });
}

function focusedTaskText(task, taskInstructions) {
  const lines = [];
  if (task !== null && typeof task === 'object') {
    const number = task.number !== undefined && task.number !== null ? String(task.number) : '?';
    const title = task.title !== undefined && task.title !== null ? String(task.title) : '';
    lines.push(`Task: ${number} ${title}`.trim());
    const risk = task.risk !== null && typeof task.risk === 'object' ? task.risk : null;
    if (risk !== null) {
      const reasons = Array.isArray(risk.reasons) ? risk.reasons.join(', ') : '';
      lines.push(`Risk: ${risk.level ?? 'unknown'}${reasons === '' ? '' : ` (${reasons})`}`);
    }
    if (Array.isArray(task.writeSet)) {
      lines.push(`Write set: ${task.writeSet.join(', ')}`);
    }
    if (typeof task.verify === 'string' && task.verify !== '') {
      lines.push(`Verify: ${task.verify}`);
    }
  } else if (typeof task === 'string' && task !== '') {
    lines.push(task);
  }
  if (typeof taskInstructions === 'string' && taskInstructions.trim() !== '') {
    if (lines.length > 0) {
      lines.push('');
    }
    lines.push(taskInstructions.trim());
  }
  return lines.join('\n');
}

export function buildFocusedReviewPacket({
  specDirAbs, slug, systemPrompt, guide, graph, task, taskInstructions, resultSummary, diff, verifyReceipt,
} = {}) {
  const guideValue = guide !== undefined && guide !== null
    ? guide
    : (typeof specDirAbs === 'string' ? readSpecGuide({ specDirAbs }) : {});
  const taskValue = task !== null && typeof task === 'object'
    ? task
    : { title: focusedTaskText(task, taskInstructions) };
  return selectContextForRole({
    role: 'focused-reviewer',
    specDirAbs,
    slug,
    systemPrompt,
    guide: guideValue,
    task: taskValue,
    tasksText: guideValue['tasks.md'],
    refs: taskValue.refs,
    writeSet: taskValue.writeSet,
    verify: taskValue.verify,
    taskInstructions,
    diff,
    workerResult: resultSummary,
    verifyReceipt,
  });
}

export function writeReviewArtifact({
  specDirAbs, runId, date, verdict, reviewer, summary, findings, reviewedCommit, graphSummary, specDirRel,
} = {}) {
  const dir = String(specDirAbs ?? '');
  const file = path.join(dir, 'implementation-review.md');
  const clean = normalizeFindings(findings);
  const blockers = clean.filter((entry) => entry.severity === 'blocker').length;
  const lines = [
    `## Run ${runId} — ${date} — ${verdict}`,
    '',
    `- reviewer: ${reviewer ?? 'unknown'}`,
    `- commit: ${reviewedCommit ?? 'unknown'}`,
    `- findings: ${clean.length} (${blockers} blocker${blockers === 1 ? '' : 's'})`,
  ];
  if (graphSummary !== null && typeof graphSummary === 'object') {
    const files = Number(graphSummary.files ?? 0);
    const tasks = Number(graphSummary.tasks ?? 0);
    lines.push(`- graph: ${files} file${files === 1 ? '' : 's'}, ${tasks} task${tasks === 1 ? '' : 's'}`);
  }
  lines.push(
    '',
    String(summary ?? '').trim(),
    '',
    '### Findings',
    '',
  );
  if (clean.length === 0) {
    lines.push('No findings.');
  } else {
    for (const entry of clean) {
      const where = `${entry.file === '' ? 'general' : entry.file}:${entry.line}`;
      const requirement = entry.requirement ?? 'general';
      lines.push(`- [${entry.severity}] ${entry.id} · ${where} · ${requirement} — ${entry.message}`);
    }
  }
  const block = `${lines.join('\n')}\n`;
  const existing = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const next = existing.trim() === '' ? block : `${existing.replace(/\s+$/, '')}\n\n${block}`;
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, next, 'utf8');
  return typeof specDirRel === 'string' && specDirRel !== ''
    ? { file, rel: `${specDirRel.replace(/\\/g, '/').replace(/\/+$/, '')}/implementation-review.md` }
    : { file };
}

export function writeFindings({
  projectRoot, spec, runId, verdict, reviewer, findings, artifactRel, scope, now,
} = {}) {
  const clean = normalizeFindings(findings);
  const createdAt = typeof now === 'string' && now !== '' ? now : new Date().toISOString();
  const body = {
    schemaVersion: 1,
    spec,
    runId,
    verdict,
    reviewer,
    createdAt,
    findings: clean,
    artifact: artifactRel,
    nextSteps: {
      fixTasksCommand: `speclevel exec fix-tasks ${spec} --run-id ${runId}`,
      reopenTasks: `speclevels done tasks are reopened through a spec amendment: speclevel raise ${spec} --kind amendment then speclevel amend apply ${spec} <n>`,
      amendCommand: `speclevel amend apply ${spec} <n>`,
    },
    scope,
  };
  const file = path.join(String(projectRoot), '.speclevel', 'exec', String(spec), 'findings.json');
  mkdirSync(path.dirname(file), { recursive: true });
  writeAtomic(file, `${JSON.stringify(body, null, 2)}\n`);
  return file;
}

function oneLine(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

export function fixTaskProposals({ spec, findings, startNumber = 1 } = {}) {
  const clean = normalizeFindings(findings);
  const blocks = [];
  const numbers = [];
  let number = Number.isInteger(startNumber) && startNumber >= 1 ? startNumber : 1;
  for (const entry of clean) {
    const filesLine = entry.file !== '' ? entry.file : 'tasks.md';
    const where = `${entry.file === '' ? 'general' : entry.file}:${entry.line}`;
    const requirement = entry.requirement ?? 'implementation-review';
    blocks.push([
      `- [ ] ${number}. [fix] ${oneLine(entry.message)} (${where})`,
      `  - Files: ${filesLine}`,
      '  - _Type: backend',
      '  - _Tests: yes',
      `  - _Requirements: ${requirement}`,
    ].join('\n'));
    numbers.push(number);
    number += 1;
  }
  return { blocks, numbers, text: blocks.length === 0 ? '' : `${blocks.join('\n\n')}\n` };
}

export function renderFixTasksArtifact({ spec, runId, findings, startNumber = 1 } = {}) {
  const proposals = fixTaskProposals({ spec, findings, startNumber });
  const header = [
    `# Fix tasks for ${spec} — run ${runId}`,
    '',
    `Proposed task blocks for the findings in \`.speclevel/exec/${spec}/findings.json\`.`,
    `To apply: append the blocks below to \`specs/${spec}/tasks.md\` in a new wave, complete any`,
    `missing metadata, then run \`speclevel check ${spec}\`.`,
    'Done tasks are not reopened by editing tasks.md: reopen them through a spec amendment with',
    `\`speclevel raise ${spec} --kind amendment\` and \`speclevel amend apply ${spec} <n>\`.`,
    '',
    '## Proposed task blocks',
    '',
  ].join('\n');
  const text = proposals.text === ''
    ? `${header}No findings.\n`
    : `${header}${proposals.text}`;
  return { text, blocks: proposals.blocks, numbers: proposals.numbers };
}
