// The documentation contract: every documented command names a real verb and a flag that verb's own
// help carries, and every mermaid diagram is syntactically sound and names only finding or refusal
// codes and verbs the shipped tool knows.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CATALOGUE } from '../src/findings.js';
import { findVerb, verbHelp } from '../src/verbs.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function normalizeEol(text) {
  return text.replace(/\r\n/g, '\n');
}

function markdownFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      markdownFiles(full, out);
    } else if (entry.name.endsWith('.md')) {
      out.push(path.relative(ROOT, full).replaceAll('\\', '/'));
    }
  }
  return out;
}

function fencedBlocks(text) {
  const blocks = [];
  const pattern = /```[^\n]*\n([\s\S]*?)```/g;
  let match = pattern.exec(text);
  while (match !== null) {
    blocks.push(match[1]);
    match = pattern.exec(text);
  }
  return blocks;
}

const DOC_FILES = [
  'README.md',
  ...markdownFiles(path.join(ROOT, 'docs')).sort(),
  ...markdownFiles(path.join(ROOT, 'examples')).filter((name) => name.endsWith('/README.md')).sort(),
];

const GLOBAL_FLAGS = new Set(['--dir', '--profile', '--json', '--help', '--version']);

function assertCommand(text, source) {
  const match = /^(?:npx\s+)?speclevel\s+(\S+)(.*)$/.exec(text);
  if (match === null) {
    return null;
  }
  const verb = match[1];
  if (verb.startsWith('-')) {
    return null;
  }
  const row = findVerb(verb);
  assert.notEqual(row, null, `${source} documents unknown verb "${verb}" in "${text}"`);
  const help = verbHelp(row);
  for (const flagMatch of match[2].matchAll(/(?:^|\s)(--[a-z][a-z0-9-]*)/g)) {
    const flag = flagMatch[1];
    if (GLOBAL_FLAGS.has(flag)) {
      continue;
    }
    assert.ok(
      Array.isArray(row.flags) && row.flags.includes(flag),
      `${source} documents flag "${flag}" on "${verb}", which the verb does not accept ("${text}")`,
    );
    assert.ok(
      help.includes(flag),
      `${source} documents flag "${flag}" on "${verb}", which its --help omits`,
    );
  }
  return verb;
}

test('every documented command names a real verb and its accepted flags', () => {
  assert.ok(DOC_FILES.length >= 15, `expected at least 15 documentation files, found ${DOC_FILES.length}`);
  let commands = 0;
  for (const file of DOC_FILES) {
    const text = normalizeEol(readFileSync(path.join(ROOT, file), 'utf8'));
    for (const block of fencedBlocks(text)) {
      for (const rawLine of block.split('\n')) {
        const line = rawLine.trim().replace(/^\$\s+/, '');
        if (assertCommand(line, file) !== null) {
          commands += 1;
        }
      }
    }
  }
  assert.ok(commands >= 40, `scanned only ${commands} documented commands; expected at least 40`);
});

// Codes a skill may stop with (D_/G_) and the refusal codes of the CLI are not in the finding
// catalogue, so the known set unions the catalogue with every code token the source and skills name.
function knownCodes() {
  const known = new Set(CATALOGUE.map((entry) => entry.code));
  const files = [
    ...markdownFiles(path.join(ROOT, 'assets')),
    ...readdirSync(path.join(ROOT, 'src'), { recursive: true })
      .map((name) => path.join(ROOT, 'src', String(name)))
      .filter((full) => full.endsWith('.js')),
  ];
  const pattern = /(^|[^A-Za-z0-9_])((?:E|R|D|G|L|LIGHT|UNCITED)_[A-Z0-9_]+)(?![A-Za-z0-9_])/g;
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    let match = pattern.exec(text);
    while (match !== null) {
      known.add(match[2]);
      match = pattern.exec(text);
    }
  }
  return known;
}

function mermaidBlocks() {
  const blocks = [];
  for (const file of markdownFiles(path.join(ROOT, 'docs')).sort()) {
    const text = normalizeEol(readFileSync(path.join(ROOT, file), 'utf8'));
    const pattern = /```mermaid\n([\s\S]*?)```/g;
    let match = pattern.exec(text);
    while (match !== null) {
      blocks.push({ file, body: match[1] });
      match = pattern.exec(text);
    }
  }
  return blocks;
}

function checkBrackets(line, where) {
  const stripped = line.replace(/"[^"]*"/g, '""');
  assert.equal((stripped.match(/"/g) ?? []).length % 2, 0, `${where}: unbalanced quotes in "${line}"`);
  const pairs = { ']': '[', '}': '{', ')': '(' };
  const stack = [];
  for (const char of stripped) {
    if (char === '[' || char === '{' || char === '(') {
      stack.push(char);
    } else if (char in pairs) {
      assert.equal(stack.pop(), pairs[char], `${where}: unbalanced "${char}" in "${line}"`);
    }
  }
  assert.equal(stack.length, 0, `${where}: unclosed bracket in "${line}"`);
}

test('every mermaid block parses and names only known codes and verbs', () => {
  const blocks = mermaidBlocks();
  assert.ok(blocks.length >= 32, `expected at least 32 mermaid blocks under docs/, found ${blocks.length}`);
  const known = knownCodes();
  const seenCodes = new Set();
  let namedVerbs = 0;

  for (const { file, body } of blocks) {
    const lines = body.split('\n');
    const first = lines.find((line) => line.trim() !== '');
    assert.match(
      first.trim(),
      /^(?:flowchart (?:TD|LR|TB|RL)|sequenceDiagram|stateDiagram-v2)$/,
      `${file}: mermaid block starts with "${first.trim()}"`,
    );

    const flow = first.trim().startsWith('flowchart ');
    const definitions = new Set();

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (line === '' || line === first.trim()) {
        continue;
      }
      checkBrackets(line, `${file} mermaid`);

      if (flow) {
        const stripped = line.replace(/"[^"]*"/g, '""');
        for (const def of stripped.matchAll(/\b([A-Za-z][A-Za-z0-9_]*)\s*(?:\[|\{|\()/g)) {
          definitions.add(def[1]);
        }
        if (line.startsWith('subgraph ') || line === 'end') {
          continue;
        }
        const edge = /^([A-Za-z][A-Za-z0-9_]*)(?:\[[^\]]*\]|\{[^}]*\}|\([^)]*\))?\s*(?:-->|-\.->)\s*(?:\|[^|]*\|\s*)?([A-Za-z][A-Za-z0-9_]*)/.exec(stripped);
        if (edge === null) {
          assert.match(
            stripped,
            /^[A-Za-z][A-Za-z0-9_]*(?:\[[^\]]*\]|\{[^}]*\}|\([^)]*\))$/,
            `${file}: unparsed flowchart line "${line}"`,
          );
          continue;
        }
        assert.ok(definitions.has(edge[1]), `${file}: edge source "${edge[1]}" is not a node`);
        definitions.add(edge[1]);
        definitions.add(edge[2]);
      }

      for (const code of line.matchAll(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g)) {
        seenCodes.add(code[0]);
        assert.ok(known.has(code[0]), `${file}: mermaid names unknown code "${code[0]}"`);
      }
      for (const verbMatch of line.matchAll(/\bspeclevel\s+([a-z][a-z-]*)/g)) {
        namedVerbs += 1;
        assert.notEqual(
          findVerb(verbMatch[1]),
          null,
          `${file}: mermaid names unknown verb "${verbMatch[1]}"`,
        );
      }
      if (/\bspeclevel\s+[a-z]/.test(line)) {
        const commandMatch = /\bspeclevel\s+([^"\]]+)/.exec(line);
        if (commandMatch !== null) {
          assertCommand(`speclevel ${commandMatch[1]}`, `${file} mermaid`);
        }
      }
    }

    if (flow) {
      assert.ok(definitions.size > 0, `${file}: flowchart defines no nodes`);
    }
  }

  assert.ok(seenCodes.size >= 20, `mermaid blocks name only ${seenCodes.size} codes`);
  assert.ok(namedVerbs >= 8, `mermaid blocks name only ${namedVerbs} commands`);
});

test('the routing docs describe agent free-text intent routing, the resolve helper and typed exactness', () => {
  const read = (file) => normalizeEol(readFileSync(path.join(ROOT, file), 'utf8'));
  const routing = read('docs/business/01-user-and-routing.md');
  const readme = read('README.md');
  for (const [name, text] of [
    ['docs/business/01-user-and-routing.md', routing],
    ['README.md', readme],
  ]) {
    assert.doesNotMatch(
      text,
      /the only mapping|classifies nothing itself|classify nothing yourself/i,
      `${name}: the stale only-mapping claim is gone`,
    );
    assert.match(text, /deterministic helper/, `${name}: resolve is described as the deterministic helper`);
    assert.match(text, /decision table/, `${name}: the agent applies a general decision table`);
    assert.match(text, /bugfix/, `${name}: a bugfix request is named as a defect`);
    assert.match(text, /asks nothing/, `${name}: the typed path asks nothing`);
  }
});

test('the changed diagrams reflect the code they describe', () => {
  const blocks = mermaidBlocks();
  const execution = blocks.filter((entry) => entry.file === 'docs/business/05-execution.md').map((entry) => entry.body).join('\n');
  const gates = blocks.filter((entry) => entry.file === 'docs/business/07-reading-and-gates.md').map((entry) => entry.body).join('\n');
  assert.match(execution, /stale source and old reviewed date warn/);
  for (const code of ['PROOF_REF_UNRESOLVED', 'INTENT_CHECK_FILE_MISSING', 'INTENT_CHECK_TEST_MISSING', 'INTENT_CHECK_UNNAMED']) {
    assert.ok(gates.includes(code), `07 merge-gate diagram omits ${code}`);
  }
});

test('the V12 docs state the released 0.5.0 state, the qualitative comparison and the V12 flow facts', () => {
  const read = (file) => normalizeEol(readFileSync(path.join(ROOT, file), 'utf8'));
  const readme = read('README.md');
  const flat = readme.replace(/\s+/g, ' ');
  for (const fact of [
    '0.5.0',
    'How the approaches differ (qualitative; not a benchmark result)',
    'established approaches',
    'RESULTS-*.md',
  ]) {
    assert.ok(flat.includes(fact), `README omits released/V14 fact "${fact}"`);
  }
  for (const bench of ['docs/flow-bench.md', 'docs/flow-bench-results.md', 'docs/authoring-closure-bench.md']) {
    assert.ok(readme.includes(`(${bench})`), `README omits the bench document link ${bench}`);
  }
  for (const stale of ['$0.1975', 'zero/boost', 'OpenSpec 2.4.0 (v3r run)', '18 811 / 47', '17 (8 firsts)', '208,689', '331,504', '37.05', '63/63', '77 tests', 'Branch status', 'not yet merged', 'funtomd/v8-runtime', 'a585232', '245a491', 'speclevel@0.4.0']) {
    assert.ok(!readme.includes(stale), `README still carries benchmark/stale comparison fact "${stale}"`);
  }
  assert.ok(
    !readme.split('\n').some((line) => line.startsWith('|') && line.includes('OpenSpec')),
    'README keeps OpenSpec out of the numeric comparison tables',
  );
  const routing = read('docs/business/01-user-and-routing.md');
  assert.match(routing, /create nothing yet/i, '01 routing diagram keeps the create-nothing confirmation rule');
  const overview = read('docs/business/README.md');
  assert.match(overview, /quality-critical warnings/i, 'the business overview names the one targeted quality pass');
  assert.match(overview, /proof parity/i, 'the business overview names proof parity');
  const orchestration = read('docs/business/10-orchestration.md');
  assert.match(orchestration, /fresh specialised implementer/i, '10-orchestration names the fresh specialised implementer');
  const flow = read('docs/business/11-flow.md');
  assert.match(flow, /targeted fix pass/i, '11-flow names the ONE targeted fix pass');
  assert.match(flow, /never an authoring\s+session handoff/i, '11-flow states there is no authoring session handoff');
  const execution = read('docs/execution.md');
  assert.match(execution, /No execution mode hands an authoring session to a worker/, 'docs/execution.md states the no-handoff rule');
  const glossary = read('glossary.md');
  assert.match(glossary, /proof parity/, 'glossary names proof parity');
});
