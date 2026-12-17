// Pure prompt renderers for the `flow` command's four roles. Text in, prompt
// text out: no filesystem, no process, no printing (contracts/flow.md Prompts).

import {
  approvedWorkerGuide, implementationRoleText, implementationSliceText,
} from '../execution/implementation-context.js';

function asText(value) {
  return value === null || value === undefined ? '' : String(value);
}

function lines(value) {
  if (Array.isArray(value)) {
    return value.map(asText).filter((line) => line.trim() !== '');
  }
  const text = asText(value);
  return text.trim() === '' ? [] : [text];
}

function block(title, body) {
  const text = asText(body).replace(/\r/g, '').trim();
  if (text === '') {
    return '';
  }
  return `## ${title}\n\n${text}`;
}

function listBlock(title, values) {
  const items = lines(values);
  if (items.length === 0) {
    return '';
  }
  return `## ${title}\n\n${items.map((item) => `- ${item}`).join('\n')}`;
}

function joinBlocks(blocks) {
  return `${blocks.filter((part) => part !== '').join('\n\n')}\n`;
}

// The review round grammar and result JSON shape from the flow contract.
function reviewGrammar(kind, extra) {
  const kindLine = kind === 'gate'
    ? '- kind: gate\n- reviewer: <reviewer-id>\n- task: <task-number>\n- base: <claim-base-sha>'
    : '- kind: text\n- reviewer: <reviewer-id>';
  return [
    '## Review round grammar',
    '',
    'Append one round block to `review.md` in this exact shape:',
    '',
    '```',
    '## Round <N> — <YYYY-MM-DD> — <reviewer-id>',
    '',
    kindLine,
    '',
    '**Verdict: <APPROVED|CHANGES REQUESTED|BLOCKED>** · <N> blockers · mode heavy',
    '```',
    '',
    '<N> is the highest `## Round <N>` heading in the whole `review.md` before this turn plus one;',
    'the heading reviewer id equals the `- reviewer:` field and the result `reviewer`;',
    '`APPROVED` requires 0 blockers; the reviewer id must differ from the author or worker session id.',
    ...(extra === '' ? [] : ['', extra]),
  ].join('\n');
}

const TEST_REVIEW_RULES = [
  '## Test review rules',
  '',
  'Inspect existing tests and helpers first: flag duplicate render/TestBed/DOM harness or helper setup when an existing equivalent exists.',
  'Flag tests that miss exercising the UI at the layer where the bug or feature manifests, including UI-flow bug tests that never tick or remove the duplicate through the rendered DOM.',
  'Keep tests compact and roughly proportional to the behaviour change: cut setup duplication and keep assertions; flag raw exact-text assertions where markup may pad whitespace instead of normalized/trimmed text or DOM structure consistent with the stated text-format invariant.',
].join('\n');

const RESULT_GRAMMAR = [
  '## Result JSON',
  '',
  'Return the result JSON object:',
  '',
  '```json',
  '{ "verdict": "APPROVED|CHANGES REQUESTED|BLOCKED", "blockers": 0, "reviewer": "<reviewer-id>", "session": "<session-id, optional>", "summary": "<one line>" }',
  '```',
].join('\n');

function specEntries(specs) {
  if (Array.isArray(specs)) {
    return specs.map((entry) => [
      asText(entry && (entry.name ?? entry.path) !== undefined ? (entry.name ?? entry.path) : 'specification'),
      asText(entry && entry.text !== undefined ? entry.text : entry),
    ]);
  }
  if (specs !== null && typeof specs === 'object') {
    return Object.entries(specs).map(([name, text]) => [asText(name), asText(text)]);
  }
  return [];
}

function textBlock(title, value) {
  if (value === null || typeof value !== 'object') {
    const text = asText(value);
    return text.trim() === '' ? '' : `## ${title}\n\n${text.replace(/\r/g, '').trim()}`;
  }
  return `## ${title}\n\n\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\``;
}

// The complete current specification guide: every spec `*.md` file (intent, architecture,
// contracts, tasks, grill, review) verbatim, never truncated.
function specGuideBlock(guide) {
  const entries = specEntries(guide)
    .filter(([, text]) => text.trim() !== '')
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
  if (entries.length === 0) {
    return '';
  }
  const parts = entries.map(([name, text]) => `### ${name}\n\n${text.replace(/\r/g, '').trim()}`);
  return `## Specification guide\n\n${parts.join('\n\n')}`;
}

const PORTABLE_VERIFY_RULE = '## Portable verify rule\n\nSpecification artifacts never carry machine-dependent absolute paths. A verify command is repository-relative, for example `npm --prefix app test -- --watch=false` or a relative node script.';

export function authorStagePrompt(options = {}) {
  const input = options !== null && typeof options === 'object' ? options : {};
  const {
    slug, lane, stage, description, artifactPath, artifactPaths, source, existingFiles, findings, specGuide,
  } = input;
  const listed = Array.isArray(artifactPaths)
    ? artifactPaths.map((entry) => asText(entry).trim()).filter((entry) => entry !== '')
    : [];
  const single = asText(artifactPath).trim();
  const named = listed.length > 0 ? listed : (single === '' ? [] : [single]);
  const artifactLine = listed.length > 0
    ? `- Artifacts: ${named.join(', ')}`
    : `- Artifact: ${asText(artifactPath)}`;
  const phaseRules = named.length > 0
    ? `Write only the named artifact(s) for this stage (${named.join(', ')}) inside the specification directory; do not edit any other file.`
    : 'Write only the named artifact(s) for this stage inside the specification directory; do not edit any other file.';
  const stamp = `# Author stage prompt: ${asText(stage)}`;
  return joinBlocks([
    stamp,
    `- Specification: ${asText(slug)}\n- Lane: ${asText(lane)}\n- Stage: ${asText(stage)}\n- Description: ${asText(description)}\n${artifactLine}`,
    textBlock('Recorded source', source),
    specGuideBlock(specGuide),
    listBlock('Existing files', existingFiles),
    `## Phase rules\n\n${phaseRules}`,
    PORTABLE_VERIFY_RULE,
    textBlock('Prior findings', findings),
  ]);
}

export function textReviewPrompt(options = {}) {
  const input = options !== null && typeof options === 'object' ? options : {};
  const { slug, specs, roundCount } = input;
  const entries = specEntries(specs);
  const specBlocks = entries
    .filter(([, text]) => text.trim() !== '')
    .map(([name, text]) => `### ${name}\n\n${text.replace(/\r/g, '').trim()}`);
  const count = Number.isInteger(roundCount) ? roundCount : entries.length === 0 ? 0 : Number(roundCount) || 0;
  return joinBlocks([
    `# Review prompt: specification ${asText(slug)}`,
    `- Specification: ${asText(slug)}\n- Rounds so far in review.md: ${count}`,
    specBlocks.length === 0 ? '' : `## Specification text\n\n${specBlocks.join('\n\n')}`,
    reviewGrammar('text'),
    RESULT_GRAMMAR,
  ]);
}

export function workerPrompt(options = {}) {
  const input = options !== null && typeof options === 'object' ? options : {};
  const {
    spec, task, attempt, base, bundle, grillText, lastApprovedRound, writeSet, verify, forbiddenPaths, specGuide,
    baselineTestFiles, implementationSlice,
  } = input;
  const verifyText = lines(verify).join('\n');
  const bundleText = typeof bundle === 'string' || bundle === undefined || bundle === null
    ? asText(bundle)
    : JSON.stringify(bundle, null, 2);
  const approvedGuide = approvedWorkerGuide(specGuide);
  const hasGuide = Object.keys(approvedGuide).length > 0;
  const declared = Array.isArray(writeSet) ? writeSet.map(String) : [];
  const slice = typeof implementationSlice === 'string'
    ? implementationSlice
    : implementationSliceText({
      guide: specGuide,
      task: { number: task },
      writeSet: declared,
      baselineTestFiles,
    });
  return joinBlocks([
    '## Worker prompt',
    implementationRoleText({ taskNumber: task, writeSet: declared, baselineTestFiles }),
    `- Spec: ${asText(spec)}\n- Task: ${asText(task)}\n- Attempt: ${asText(attempt)}\n- Claim base: ${asText(base)}`,
    specGuideBlock(approvedGuide),
    hasGuide ? '' : block('Task bundle', bundleText),
    hasGuide ? '' : block('Grill decisions', grillText),
    hasGuide ? '' : block('Last approved round', lastApprovedRound),
    block('Implementation slice', slice),
    listBlock('Declared write set', declared),
    block('Verify command', verifyText),
    listBlock('Forbidden paths', forbiddenPaths),
    '## Rules\n\nCommit your changes on the claim base, write the result JSON, and never call `done`.',
  ]);
}

export function taskReviewPrompt(options = {}) {
  const input = options !== null && typeof options === 'object' ? options : {};
  const {
    slug, task, base, taskBlock, requirements, contracts, diff, verifyReceipt, checkReceipt, roundCount, specGuide,
  } = input;
  const count = Number.isInteger(roundCount) ? roundCount : 0;
  const requirementText = Array.isArray(requirements)
    ? requirements.map(asText).filter((text) => text.trim() !== '').join('\n\n')
    : asText(requirements);
  const contractText = Array.isArray(contracts)
    ? contracts.map((entry) => {
      if (entry && typeof entry === 'object') {
        const name = asText(entry.path ?? entry.name);
        return name === '' ? asText(entry.text) : `### ${name}\n\n${asText(entry.text)}`;
      }
      return asText(entry);
    }).filter((text) => text.trim() !== '').join('\n\n')
    : asText(contracts);
  return joinBlocks([
    `# Review prompt: task ${asText(task)} of ${asText(slug)}`,
    `- Specification: ${asText(slug)}\n- Task: ${asText(task)}\n- Base: ${asText(base)}\n- Rounds so far in review.md: ${count}`,
    specGuideBlock(specGuide),
    block('Task block', taskBlock),
    block('Cited requirements', requirementText),
    block('Cited contracts', contractText),
    block('Task diff', diff),
    textBlock('Verify receipt', verifyReceipt),
    textBlock('Check receipt', checkReceipt),
    TEST_REVIEW_RULES,
    reviewGrammar('gate'),
    RESULT_GRAMMAR,
  ]);
}
