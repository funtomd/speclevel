// Advisory planned edit graph (from a specification's tasks.md plus repo scan/index)
// and the changed-files graph built from validated worker results.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { readPlan } from '../commands/next.js';
import { parseTasks } from '../markers.js';
import { isTestFile } from './test-integrity.js';

const SCAN_IGNORED = new Set([
  'node_modules', '.git', '.speclevel', 'dist', 'build', 'coverage', '.cache', '.next', '.nuxt', 'out', '.orca',
]);

const CONFIG_BASENAMES = new Set([
  'package.json', 'tsconfig.json', 'jsconfig.json', '.eslintrc', '.prettierrc',
  'babel.config.js', 'vite.config.js', 'vitest.config.ts', 'jest.config.js',
]);

export function isSensitivePath(relPath) {
  const lower = String(relPath ?? '').replace(/\\/g, '/').toLowerCase();
  if (lower === '') {
    return false;
  }
  const segments = lower.split('/');
  if (segments.some((segment) => segment === '.git' || segment === '.speclevel' || segment === 'node_modules')) {
    return true;
  }
  const base = segments[segments.length - 1];
  if (base === '.env' || base.startsWith('.env.')) return true;
  if (/\.(pem|key)$/.test(base)) return true;
  if (lower.includes('credentials') || lower.includes('secret') || lower.includes('token')) return true;
  if (base.startsWith('id_rsa')) return true;
  if (base === '.npmrc' || base === '.pypirc') return true;
  return false;
}

export function classifyPath(relPath) {
  const rel = String(relPath ?? '').replace(/\\/g, '/');
  if (isTestFile(rel)) {
    return 'test';
  }
  if (/\.(css|scss|sass|less|styl)$/i.test(rel)) {
    return 'style';
  }
  const base = rel.split('/').pop().toLowerCase();
  if (CONFIG_BASENAMES.has(base)
    || /\.config\.[a-z]+$/i.test(rel)
    || /^\.(?:github|vscode|husky)\//i.test(rel)) {
    return 'config';
  }
  return 'target';
}

function ignoreMatcher(ignoreDirs) {
  const set = new Set(SCAN_IGNORED);
  if (Array.isArray(ignoreDirs)) {
    for (const raw of ignoreDirs) {
      const normalized = String(raw ?? '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
      if (normalized !== '') {
        set.add(normalized);
      }
    }
  }
  return set;
}

export function scanRepoFiles({ projectRoot, ignoreDirs = [], maxFiles = 5000 } = {}) {
  const ignored = ignoreMatcher(ignoreDirs);
  const extra = [...ignored].filter((entry) => entry.includes('/'));
  const files = [];
  const walk = (dir, prefix) => {
    if (files.length >= maxFiles) {
      return;
    }
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      if (files.length >= maxFiles) {
        return;
      }
      const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        if (ignored.has(entry.name) || extra.some((entryRel) => rel === entryRel || rel.startsWith(`${entryRel}/`))) {
          continue;
        }
        walk(path.join(dir, entry.name), rel);
      } else if (entry.isFile()) {
        if (isSensitivePath(rel)) {
          continue;
        }
        files.push(rel);
      }
    }
  };
  walk(projectRoot, '');
  return files.sort().slice(0, maxFiles);
}

function readTextSafe(file) {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

export function detectIndex({ projectRoot, head = null } = {}) {
  const root = String(projectRoot ?? '');
  const candidates = [
    { kind: 'codegraph', marker: path.join(root, '.codegraph', 'codegraph.db'), commitFile: path.join(root, '.codegraph', 'commit.txt') },
    { kind: 'serena', marker: path.join(root, '.serena', 'project.yml'), alt: path.join(root, '.serena', 'project.json'), commitFile: path.join(root, '.serena', 'commit.txt') },
  ];
  for (const candidate of candidates) {
    const present = existsSync(candidate.marker) || (candidate.alt !== undefined && existsSync(candidate.alt));
    if (!present) {
      continue;
    }
    const commitText = readTextSafe(candidate.commitFile);
    const indexCommit = commitText === null ? null : commitText.trim() || null;
    const fresh = indexCommit !== null && head !== null && head !== undefined && indexCommit === head;
    return { present: true, kind: candidate.kind, indexCommit, fresh };
  }
  return { present: false, kind: 'none', indexCommit: null, fresh: false };
}

function readIndexFileList(projectRoot, kind) {
  const dirName = kind === 'codegraph' ? '.codegraph' : kind === 'serena' ? '.serena' : null;
  if (dirName === null) {
    return [];
  }
  const text = readTextSafe(path.join(String(projectRoot ?? ''), dirName, 'index.json'));
  if (text === null) {
    return [];
  }
  try {
    const parsed = JSON.parse(text);
    const files = parsed !== null && typeof parsed === 'object' ? parsed.files : null;
    if (Array.isArray(files)) {
      return files.filter((entry) => typeof entry === 'string');
    }
    if (files !== null && typeof files === 'object') {
      return Object.keys(files);
    }
  } catch {
    // malformed optional index is ignored
  }
  return [];
}

export const DEFAULT_RISK_RULES = Object.freeze({
  sharedFiles: true,
  pathPatterns: Object.freeze(['**/public/**', '**/api/**', '**/contracts/**', '**/migrations/**', '**/*.d.ts']),
  titleKeywords: Object.freeze(['public api', 'contract', 'migration', 'schema', 'auth', 'payment']),
});

function globToRegExp(pattern) {
  let out = '^';
  for (let index = 0; index < pattern.length; index += 1) {
    const ch = pattern[index];
    if (ch === '*') {
      if (pattern[index + 1] === '*') {
        if (pattern[index + 2] === '/') {
          out += '(?:.*/)?';
          index += 2;
        } else {
          out += '.*';
          index += 1;
        }
      } else {
        out += '[^/]*';
      }
    } else if (ch === '?') {
      out += '[^/]';
    } else {
      out += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  out += '$';
  return new RegExp(out);
}

function matchPathPattern(pattern, rel) {
  return globToRegExp(String(pattern).replace(/\\/g, '/')).test(String(rel).replace(/\\/g, '/'));
}

function normalizeRelPath(raw) {
  if (typeof raw !== 'string') {
    return null;
  }
  let value = raw.trim().replace(/\\/g, '/');
  if (value === '') {
    return null;
  }
  while (value.startsWith('./')) {
    value = value.slice(2);
  }
  if (value.startsWith('/') || /^[a-zA-Z]:/.test(value)) {
    return null;
  }
  const segments = value.split('/').filter((segment) => segment !== '' && segment !== '.');
  if (segments.length === 0 || segments.includes('..')) {
    return null;
  }
  return segments.join('/');
}

function uniqueSorted(values) {
  return [...new Set(values)].sort();
}

function ascendingNumeric(a, b) {
  return Number(a) - Number(b);
}

function sortedObject(entries) {
  const out = {};
  for (const key of Object.keys(entries).sort()) {
    out[key] = entries[key];
  }
  return out;
}

function stemOf(relPath) {
  const base = relPath.split('/').pop();
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(0, dot) : base;
}

export function buildPlannedGraph(options = {}) {
  const input = options !== null && typeof options === 'object' ? options : {};
  const { projectRoot, config, head = null, now = null, slug = null } = input;
  const specDir = input.specDir
    ? path.resolve(input.specDir)
    : (input.specDirRel && projectRoot ? path.resolve(projectRoot, input.specDirRel) : null);
  const specDirRel = input.specDirRel
    ? String(input.specDirRel).replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '')
    : (specDir && projectRoot ? path.relative(projectRoot, specDir).replace(/\\/g, '/') : null);

  let tasksText = input.tasksText;
  if (tasksText === undefined || tasksText === null) {
    const tasksFile = specDir ? path.join(specDir, 'tasks.md') : null;
    tasksText = tasksFile !== null ? (readTextSafe(tasksFile) ?? '') : '';
  }
  const parsed = parseTasks(tasksText);

  let plan = null;
  if (specDir !== null && projectRoot !== undefined) {
    try {
      plan = readPlan(specDir, projectRoot);
    } catch {
      plan = null;
    }
  }
  const planRow = (number) => {
    if (plan === null || !Array.isArray(plan.rows)) {
      return null;
    }
    return plan.rows.find((row) => String(row.number) === String(number)) ?? null;
  };

  const executionConfig = config !== null && typeof config === 'object' && config.execution !== null && typeof config.execution === 'object'
    ? config.execution
    : {};
  const riskOverrides = executionConfig.riskRules !== null && typeof executionConfig.riskRules === 'object'
    ? executionConfig.riskRules
    : {};
  const riskRules = {
    sharedFiles: riskOverrides.sharedFiles !== undefined ? Boolean(riskOverrides.sharedFiles) : DEFAULT_RISK_RULES.sharedFiles,
    pathPatterns: Array.isArray(riskOverrides.pathPatterns) ? riskOverrides.pathPatterns : [...DEFAULT_RISK_RULES.pathPatterns],
    titleKeywords: Array.isArray(riskOverrides.titleKeywords) ? riskOverrides.titleKeywords : [...DEFAULT_RISK_RULES.titleKeywords],
  };

  // First pass: write sets per task.
  const drafts = parsed.order.map((number) => {
    const task = parsed.items.get(number);
    const declaredRaw = [
      ...(Array.isArray(task.files) ? task.files : []),
      ...(Array.isArray(task.outputs) ? task.outputs : []),
      ...(Array.isArray(task.modifies) ? task.modifies : []),
    ];
    const writeSet = uniqueSorted(declaredRaw
      .map(normalizeRelPath)
      .filter((entry) => entry !== null && !isSensitivePath(entry)));
    const inputs = uniqueSorted((Array.isArray(task.inputs) ? task.inputs : [])
      .map(normalizeRelPath)
      .filter((entry) => entry !== null && !isSensitivePath(entry)));
    const blockedIds = Array.isArray(task.blockedBy?.ids) ? task.blockedBy.ids : [];
    const deps = uniqueSorted(blockedIds.map(String)).sort(ascendingNumeric);
    return {
      number: String(number),
      task,
      writeSet,
      inputs,
      deps,
    };
  });

  const pathWriters = new Map();
  for (const draft of drafts) {
    for (const rel of draft.writeSet) {
      if (!pathWriters.has(rel)) {
        pathWriters.set(rel, []);
      }
      pathWriters.get(rel).push(draft.number);
    }
  }

  const declaredEntries = {};
  for (const draft of drafts) {
    for (const rel of draft.writeSet) {
      const writers = pathWriters.get(rel) ?? [];
      declaredEntries[rel] = {
        role: classifyPath(rel),
        tasks: writers.slice().sort(ascendingNumeric),
        declaredBy: writers.slice().sort(ascendingNumeric),
        from: 'declared',
      };
    }
  }
  for (const draft of drafts) {
    for (const rel of draft.inputs) {
      if (!declaredEntries[rel]) {
        declaredEntries[rel] = {
          role: classifyPath(rel),
          tasks: [],
          declaredBy: [draft.number],
          from: 'declared',
        };
      }
    }
  }

  // Second pass: risk and items.
  const items = {};
  for (const draft of drafts) {
    const row = planRow(draft.number);
    const reasons = [];
    const sharedFiles = draft.writeSet.filter((rel) => (pathWriters.get(rel) ?? []).length > 1);
    if (riskRules.sharedFiles) {
      for (const rel of sharedFiles) {
        reasons.push(`shared-file:${rel}`);
      }
    }
    for (const pattern of riskRules.pathPatterns) {
      if (draft.writeSet.some((rel) => matchPathPattern(pattern, rel))) {
        reasons.push(`path-rule:${pattern}`);
      }
    }
    const titleLower = String(draft.task.title ?? '').toLowerCase();
    for (const keyword of riskRules.titleKeywords) {
      if (titleLower.includes(String(keyword).toLowerCase())) {
        reasons.push(`title-keyword:${keyword}`);
      }
    }
    items[draft.number] = {
      title: draft.task.title,
      wave: row !== null ? row.wave : null,
      writeSet: draft.writeSet,
      inputs: draft.inputs,
      deps: draft.deps,
      verify: typeof draft.task.verify === 'string' ? draft.task.verify : '',
      type: draft.task.type ?? null,
      tests: draft.task.tests ?? null,
      risk: { level: reasons.length > 0 ? 'risky' : 'normal', reasons },
      parallelSafe: row !== null ? row.parallelSafe : null,
      conflictGroup: row !== null ? row.conflictGroup : null,
      sharedFiles,
    };
  }

  const wholeWriteSet = uniqueSorted(drafts.flatMap((draft) => draft.writeSet));
  const wholeShared = wholeWriteSet.filter((rel) => (pathWriters.get(rel) ?? []).length > 1);
  const wholeVerify = uniqueSorted(drafts
    .map((draft) => (typeof draft.task.verify === 'string' ? draft.task.verify.trim() : ''))
    .filter((command) => command !== ''));
  const wholeSpec = {
    writeSet: wholeWriteSet,
    sharedFiles: wholeShared,
    verify: wholeVerify,
  };

  const indexInfo = detectIndex({ projectRoot, head });
  const source = indexInfo.present ? `spec+${indexInfo.kind}+scan` : 'spec+static-scan';
  const provenance = {
    builtAt: now !== null && now !== undefined ? now : new Date().toISOString(),
    head: head ?? null,
    index: {
      present: indexInfo.present,
      kind: indexInfo.kind,
      indexCommit: indexInfo.indexCommit,
      fresh: indexInfo.fresh,
    },
    source,
    stale: indexInfo.present ? !indexInfo.fresh : false,
  };

  // Scan-derived entries: matching tests, styles, configs and optional index files.
  const files = {};
  for (const [rel, entry] of Object.entries(declaredEntries)) {
    files[rel] = entry;
  }

  if (projectRoot !== undefined) {
    const ignoreDirs = [];
    if (specDirRel) {
      ignoreDirs.push(specDirRel);
    }
    if (Array.isArray(executionConfig.ignoreDirs)) {
      ignoreDirs.push(...executionConfig.ignoreDirs.map(String));
    }
    const scanned = scanRepoFiles({ projectRoot, ignoreDirs });
    const stems = uniqueSorted(wholeWriteSet
      .map((rel) => stemOf(rel))
      .filter((stem) => stem.length >= 2));
    const testMatches = [];
    const configMatches = [];
    const styleMatches = [];
    const indexPaths = readIndexFileList(projectRoot, indexInfo.kind)
      .map(normalizeRelPath)
      .filter((entry) => entry !== null && !isSensitivePath(entry));

    for (const rel of scanned) {
      if (files[rel] !== undefined) {
        continue;
      }
      const role = classifyPath(rel);
      if (role === 'test') {
        const base = rel.split('/').pop();
        const dot = base.indexOf('.');
        const baseNoExt = dot > 0 ? base.slice(0, dot) : base;
        if (stems.some((stem) => baseNoExt.includes(stem) || base.includes(stem))) {
          testMatches.push(rel);
        }
      } else if (role === 'config') {
        configMatches.push(rel);
      } else if (role === 'style') {
        styleMatches.push(rel);
      }
    }

    for (const rel of testMatches) {
      files[rel] = { role: 'test', tasks: [], declaredBy: [], from: 'scan' };
    }
    for (const rel of uniqueSorted(configMatches).slice(0, 20)) {
      if (files[rel] === undefined) {
        files[rel] = { role: 'config', tasks: [], declaredBy: [], from: 'scan' };
      }
    }
    for (const rel of uniqueSorted(styleMatches).slice(0, 20)) {
      if (files[rel] === undefined) {
        files[rel] = { role: 'style', tasks: [], declaredBy: [], from: 'scan' };
      }
    }
    for (const rel of uniqueSorted(indexPaths).slice(0, 200)) {
      if (files[rel] === undefined) {
        files[rel] = { role: classifyPath(rel), tasks: [], declaredBy: [], from: 'index' };
      }
    }
  }

  return {
    version: 1,
    advisory: true,
    slug: slug ?? null,
    provenance,
    files: sortedObject(files),
    tasks: sortedObject(items),
    wholeSpec,
  };
}

export function buildChangedFilesGraph({ taskResults = [], now = null } = {}) {
  const list = Array.isArray(taskResults) ? taskResults : [];
  const tasks = [];
  const fileMap = new Map();

  for (const entry of list) {
    const outerTask = entry?.task;
    const result = entry?.result !== null && typeof entry?.result === 'object' ? entry.result : {};
    const taskId = String(result.task ?? outerTask ?? '');
    const files = {
      added: Array.isArray(result.files?.added) ? [...result.files.added] : [],
      changed: Array.isArray(result.files?.changed) ? [...result.files.changed] : [],
      deleted: Array.isArray(result.files?.deleted) ? [...result.files.deleted] : [],
    };
    const symbols = Array.isArray(result.symbols) ? result.symbols : [];
    const tests = Array.isArray(result.tests) ? result.tests : [];
    const deps = Array.isArray(result.deps) ? result.deps : [];
    const refs = result.refs !== null && typeof result.refs === 'object'
      ? {
        requirements: Array.isArray(result.refs.requirements) ? [...result.refs.requirements] : [],
        contracts: Array.isArray(result.refs.contracts) ? [...result.refs.contracts] : [],
      }
      : { requirements: [], contracts: [] };

    tasks.push({
      task: taskId,
      commit: result.commit ?? null,
      status: result.status ?? null,
      summary: result.summary ?? null,
      purpose: result.purpose ?? null,
      files,
      symbols,
      tests,
      deps,
      refs,
    });

    for (const status of ['added', 'changed', 'deleted']) {
      for (const rel of files[status]) {
        if (!fileMap.has(rel)) {
          fileMap.set(rel, { status, tasks: [], symbols: [] });
        }
        const record = fileMap.get(rel);
        record.status = status;
        if (!record.tasks.includes(taskId)) {
          record.tasks.push(taskId);
        }
      }
    }

    for (const symbol of symbols) {
      if (symbol === null || typeof symbol !== 'object') {
        continue;
      }
      const rel = symbol.file;
      const name = symbol.name;
      if (typeof rel !== 'string' || typeof name !== 'string') {
        continue;
      }
      if (fileMap.has(rel)) {
        const record = fileMap.get(rel);
        if (!record.symbols.includes(name)) {
          record.symbols.push(name);
        }
      }
    }
  }

  const files = {};
  const totals = { tasks: tasks.length, files: 0, added: 0, changed: 0, deleted: 0 };
  for (const rel of [...fileMap.keys()].sort()) {
    const record = fileMap.get(rel);
    files[rel] = {
      status: record.status,
      tasks: record.tasks.slice().sort(),
      symbols: record.symbols.slice().sort(),
    };
    totals.files += 1;
    totals[record.status] = (totals[record.status] ?? 0) + 1;
  }

  return {
    version: 1,
    builtAt: now !== null && now !== undefined ? now : new Date().toISOString(),
    tasks,
    files,
    totals,
  };
}
