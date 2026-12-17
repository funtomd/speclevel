// Pure helpers for the fresh implementation worker context packet: explicit implementation-only
// role block, approved-artifact guide filtering, baseline test list and a compact implementation
// slice (targets, contract signatures, callers, relevant tests, ignored dirs, graph index).

const APPROVED_ARTIFACT_BASENAMES = new Set([
  'brief.md', 'intent.md', 'requirements.md', 'architecture.md', 'design.md',
  'tasks.md', 'grill.md', 'review.md',
]);

export const IGNORED_DIRS_TEXT = 'node_modules, .git, .speclevel, .orca, dist, build, coverage, .cache, out, '
  + '.angular, .vite, .turbo, .next, .nuxt, .svelte-kit, .parcel-cache, .output, .vercel, .netlify, .astro, .expo, .docusaurus';

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'are', 'was', 'not', 'but', 'all', 'any',
  'can', 'has', 'have', 'its', 'into', 'per', 'via', 'when', 'then', 'will', 'must', 'should',
  'only', 'each', 'their', 'they', 'them', 'your', 'you', 'use', 'used', 'using', 'new', 'add',
  'fix', 'update', 'change', 'file', 'files', 'task', 'tasks', 'test', 'tests', 'code', 'spec',
  'specs', 'md',
]);

export function isTestFilePath(relPath) {
  const value = String(relPath ?? '');
  return /(^|\/)(tests?|__tests__|spec)\//i.test(value) || /\.(test|spec)\./i.test(value);
}

function isApprovedArtifactPath(relPath) {
  const lower = String(relPath ?? '').replace(/\\/g, '/').toLowerCase();
  if (lower === '' || !lower.endsWith('.md')) {
    return false;
  }
  const segments = lower.split('/');
  const base = segments[segments.length - 1];
  if (segments.includes('contracts')) {
    return true;
  }
  if (!APPROVED_ARTIFACT_BASENAMES.has(base)) {
    return false;
  }
  return !base.includes('draft');
}

export function filterApprovedReviewText(text) {
  const raw = String(text ?? '').replace(/\r\n?/g, '\n');
  if (!/^## (?:Round|Run)\b/m.test(raw)) {
    return raw;
  }
  const lines = raw.split('\n');
  const preamble = [];
  const blocks = [];
  let current = null;
  for (const line of lines) {
    if (/^## (?:Round|Run)\b/.test(line)) {
      current = [line];
      blocks.push(current);
    } else if (current === null) {
      preamble.push(line);
    } else {
      current.push(line);
    }
  }
  const kept = [preamble.join('\n')];
  for (const block of blocks) {
    const body = block.join('\n');
    const explicit = /\*\*Verdict:\s*([A-Za-z ]+)\*\*|^## Run .*?[—–-]\s*([A-Za-z ]+)\s*$/m.exec(body);
    if (explicit === null) {
      continue;
    }
    const verdict = String(explicit[1] ?? explicit[2] ?? '').trim().toUpperCase();
    if (verdict === 'APPROVED') {
      kept.push(body);
    }
  }
  return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function approvedWorkerGuide(guide) {
  const input = guide !== null && typeof guide === 'object' && !Array.isArray(guide) ? guide : {};
  const out = {};
  for (const rel of Object.keys(input).sort()) {
    if (!isApprovedArtifactPath(rel)) {
      continue;
    }
    const lower = rel.toLowerCase();
    let text = String(input[rel] ?? '');
    if (lower === 'review.md' || lower.endsWith('/review.md')) {
      text = filterApprovedReviewText(text);
    }
    if (lower.startsWith('contracts/') || lower === 'contracts.md' || lower.includes('/contracts/')) {
      text = compactContractText(rel, text.replace(/\r/g, '').trim(), [], 4000);
    }
    out[rel] = text;
  }
  return out;
}

export function resolveBaselineTestFiles({ baselineTestFiles, writeSet } = {}) {
  const listed = Array.isArray(baselineTestFiles)
    ? baselineTestFiles.map(String).map((entry) => entry.trim()).filter((entry) => entry !== '')
    : [];
  const declared = (Array.isArray(writeSet) ? writeSet : []).map(String).filter(isTestFilePath);
  return [...new Set([...listed, ...declared])].sort();
}

export function implementationRoleText({
  taskNumber = null, writeSet = [], baselineTestFiles = [], maxBaselineFiles = 120,
} = {}) {
  const declared = (Array.isArray(writeSet) ? writeSet : []).map(String).filter((entry) => entry !== '');
  const baseline = resolveBaselineTestFiles({ baselineTestFiles, writeSet: declared });
  const shown = baseline.slice(0, maxBaselineFiles);
  const baselineLine = baseline.length === 0
    ? '(none tracked)'
    : `${shown.join(', ')}${baseline.length > maxBaselineFiles ? ` (+${baseline.length - maxBaselineFiles} more)` : ''}`;
  return [
    '## Implementation role',
    '',
    `You are the implementation worker. Implement only task ${taskNumber ?? '?'}.`,
    'Do not write or edit spec artifacts (intent/brief, architecture, contracts, tasks, grill, review).',
    "Edit only files in the declared write set (plus the task's declared test files).",
    `Declared write set: ${declared.length > 0 ? declared.join(', ') : '(none)'}`,
    'Treat baseline tests as immutable: do not modify existing baseline test lines; add new tests in a new file or append at the end.',
    'Inspect existing tests and helpers first; reuse an existing render/TestBed/DOM harness helper, never duplicate an equivalent; append focused tests at the end of the existing test file or add a new file only when clearly needed.',
    'Keep the test diff compact and roughly proportional to the behaviour change (cut setup duplication, keep assertions; no hard line cap that cuts coverage); assert normalized/trimmed text or DOM structure where markup may pad whitespace; for a UI-flow bug tick/remove the duplicate through the rendered DOM, not only store calls.',
    'Run the verify command, commit, return the result JSON; never call done.',
    `Baseline test files: ${baselineLine}`,
  ].join('\n');
}

function searchTokens({ writeSet, task, symbols }) {
  const tokens = new Set();
  const add = (value) => {
    const lower = String(value ?? '').trim().toLowerCase();
    if (lower.length >= 3 && !STOPWORDS.has(lower)) {
      tokens.add(lower);
    }
  };
  for (const rel of Array.isArray(writeSet) ? writeSet : []) {
    const value = String(rel).replace(/\\/g, '/');
    add(value);
    const base = value.split('/').pop();
    add(base);
    const dot = base.lastIndexOf('.');
    if (dot > 0) {
      add(base.slice(0, dot));
    }
  }
  for (const symbol of Array.isArray(symbols) ? symbols : []) {
    add(symbol);
  }
  const title = String(task?.title ?? '');
  for (const word of title.split(/[^A-Za-z0-9_]+/)) {
    if (word.length >= 4) {
      add(word);
    }
  }
  return [...tokens];
}

function isSignatureLine(line) {
  return /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function|class|interface|type|const|let|var|enum|def|fn|pub\s+fn|func|struct|trait|method)\b/i.test(line)
    || /^\s*[\w$.<>\[\], ]+\([^)]*\)\s*(?:[:{=]|->)/.test(line);
}

function boundLine(line, maxLength = 200) {
  const text = String(line ?? '').trim();
  return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
}

function compactContractText(rel, text, tokens, maxBytes = 1500) {
  if (text.length <= maxBytes) {
    return text;
  }
  const lines = text.split('\n');
  const selected = [];
  const seen = new Set();
  const push = (line) => {
    const key = line.trim();
    if (key === '' || seen.has(key)) {
      return;
    }
    seen.add(key);
    selected.push(boundLine(line));
  };
  for (const line of lines) {
    const lower = line.toLowerCase();
    if (/^#{1,6}\s+/.test(line) && (tokens.length === 0 || tokens.some((token) => lower.includes(token)))) {
      push(line);
    }
  }
  for (const line of lines) {
    if (isSignatureLine(line)) {
      push(line);
    }
  }
  for (const line of lines) {
    const lower = line.toLowerCase();
    if (tokens.some((token) => token.length >= 4 && lower.includes(token))) {
      push(line);
    }
  }
  const capped = selected.slice(0, 30);
  return `${capped.join('\n')}\n[contract excerpt truncated; read ${rel} for the full contract]`;
}

function contractSliceBlocks(guide, tokens) {
  const blocks = [];
  for (const rel of Object.keys(guide).sort()) {
    const lower = rel.toLowerCase();
    if (!(lower.startsWith('contracts/') || lower === 'contracts.md' || lower.includes('/contracts/'))) {
      continue;
    }
    const text = String(guide[rel] ?? '').replace(/\r/g, '').trim();
    if (text === '') {
      continue;
    }
    const base = lower.split('/').pop();
    const stem = base.replace(/\.md$/, '');
    const headingHit = text.split('\n').some((line) => /^#{1,6}\s+/.test(line)
      && tokens.some((token) => line.toLowerCase().includes(token)));
    const tokenHit = tokens.some((token) => token.length >= 3 && lower.includes(token))
      || (stem.length >= 3 && tokens.includes(stem));
    if (!tokenHit && !headingHit) {
      continue;
    }
    blocks.push(`### ${rel}\n\n${compactContractText(rel, text, tokens)}`);
  }
  return blocks;
}

function callerLines(guide, tokens) {
  const lines = [];
  for (const rel of Object.keys(guide).sort()) {
    const lower = rel.toLowerCase();
    if (lower.startsWith('contracts/') || lower === 'contracts.md' || lower === 'tasks.md' || lower.endsWith('/tasks.md')) {
      continue;
    }
    const text = String(guide[rel] ?? '').replace(/\r/g, '');
    const split = text.split('\n');
    for (let index = 0; index < split.length; index += 1) {
      const line = split[index];
      const lineLower = line.toLowerCase();
      if (line.trim() === '' || line.trim().startsWith('#')) {
        continue;
      }
      if (!tokens.some((token) => token.length >= 4 && lineLower.includes(token))) {
        continue;
      }
      lines.push(`- ${rel}:${index + 1}: ${boundLine(line, 180)}`);
      if (lines.length >= 10) {
        return lines;
      }
    }
  }
  return lines;
}

function relevantTests(baseline, writeSet) {
  const stems = [...new Set((Array.isArray(writeSet) ? writeSet : [])
    .map((rel) => String(rel).split('/').pop())
    .map((base) => {
      const dot = base.lastIndexOf('.');
      return (dot > 0 ? base.slice(0, dot) : base).toLowerCase();
    })
    .filter((stem) => stem.length >= 2))];
  return baseline.filter((rel) => {
    const base = String(rel).split('/').pop().toLowerCase();
    return isTestFilePath(rel) && stems.some((stem) => base.includes(stem));
  });
}

export function implementationSliceText({
  guide, task, writeSet, baselineTestFiles, graph = null, slice = null,
} = {}) {
  const approved = approvedWorkerGuide(guide);
  const declared = (Array.isArray(writeSet) ? writeSet : []).map(String).filter((entry) => entry !== '');
  const taskSymbols = [
    ...(Array.isArray(slice?.symbols) ? slice.symbols : []),
    ...(Array.isArray(task?.symbols) ? task.symbols : []),
  ].map((entry) => (entry !== null && typeof entry === 'object' ? entry.name : entry))
    .map(String)
    .filter((entry) => entry.trim() !== '');
  const normalizedSymbols = [...new Set(taskSymbols)];
  const tokens = searchTokens({ writeSet: declared, task, symbols: normalizedSymbols });
  const contracts = contractSliceBlocks(approved, tokens);
  const callers = callerLines(approved, [...new Set([...tokens, ...normalizedSymbols.map((entry) => entry.toLowerCase())])]);
  const baseline = resolveBaselineTestFiles({ baselineTestFiles, writeSet: declared });
  const tests = relevantTests(baseline, declared);
  const graphInfo = graph !== null && typeof graph === 'object' ? graph : null;
  const index = graphInfo?.index ?? graphInfo?.provenance?.index ?? null;
  const lines = [
    '## Implementation slice (advisory; read the target files before editing)',
    `Target files: ${declared.length > 0 ? declared.join(', ') : '(none)'}`,
  ];
  if (normalizedSymbols.length > 0) {
    lines.push(`Target symbols: ${normalizedSymbols.join(', ')}`);
  }
  lines.push(
    'Exact contracts / signatures to match:',
    ...(contracts.length > 0 ? contracts : ['- (no contract slice matched; read the contracts under the specification or fetch on demand)']),
    'Callers / consumers of changed files and symbols:',
    ...(callers.length > 0 ? callers : ['- (none found in the specification guide)']),
    `Relevant test files: ${tests.length > 0 ? tests.join(', ') : '(none matched)'}`,
    `Generated/ignored dirs (do not edit): ${IGNORED_DIRS_TEXT}`,
  );
  if (graphInfo !== null) {
    const indexText = index !== null && typeof index === 'object'
      ? `index kind=${index.kind ?? 'none'} fresh=${index.fresh === true} commit=${index.indexCommit ?? 'null'}`
      : 'index unavailable';
    lines.push(`Planned graph: advisory; ${indexText}`);
  }
  return lines.join('\n');
}

export function compactWorkerExcerpt(rel, text, tokens = [], maxBytes = 1500) {
  return compactContractText(rel, String(text ?? '').trim(), tokens, maxBytes);
}

export function workerSearchTokens({ writeSet, task, symbols } = {}) {
  return searchTokens({ writeSet, task, symbols });
}
