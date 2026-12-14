// The principles checker: the rule grammar, the closed check registry, and one
// violation per failed mechanical check. The forbidden names are read from the
// contract at test time and are never typed here.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { severityOf } from '../../src/findings.js';
import { createMemoryTree } from '../../src/tree.js';
import {
  FORBIDDEN_NAMES,
  MECHANICAL_CHECKS,
  checkConstitution,
  checkPrinciples,
  parseRules,
  readForbiddenNames,
} from '../../src/checker/principles.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const REAL_PRINCIPLES = path.join(ROOT, 'principles.md');
const REAL_CONTRACT = path.join(ROOT, 'specs', 'speclevel-mvp', 'contracts', 'principles.md');
const SELF_SOURCE = path.join(ROOT, 'src', 'checker', 'principles.js');

// The specification is a planning artefact, not source: a checkout cut from master has no specs/,
// so a test that reads the living specification skips with the missing path instead of failing.
const LIVE_CONTRACT = (() => {
  try {
    return { text: readFileSync(REAL_CONTRACT, 'utf8'), missing: null };
  } catch {
    return {
      text: null,
      missing: 'the live specification is absent: specs/speclevel-mvp/contracts/principles.md',
    };
  }
})();

const SPEC_MISSING = existsSync(path.join(ROOT, 'specs', 'speclevel-mvp'))
  ? null
  : 'the live specification is absent: specs/speclevel-mvp';

// The fixture list holds one name that is not on the repository list, so the
// scan can be proved to follow the contract it is given.
const FIXTURE_NAME = 'acme-toolkit';

const CLEAN = `# Principles

1. **No runtime dependencies** — the package declares none.
   Check: mechanical no-dependencies

2. **No external toolkit is named** — behaviour is described, never the tool it came from.
   Check: mechanical no-provenance

3. **Every specification carries a grilled log** — questions and answers come before the spec.
   Check: mechanical grilled-log

4. **Every error code has a condition** — a code without a condition is a wish with a number.
   Check: mechanical error-conditions

5. **Specifications live in specs** — nothing outside the two allowed roots holds one.
   Check: mechanical spec-root

6. **The repository is written in English** — only the listed files are localised.
   Check: mechanical language-boundaries
`;

const CONTRACT = `# Contract: principles fixture

## Interface

### Forbidden names, as data

\`\`\`
${FIXTURE_NAME}
\`\`\`

## Errors

| Code | Severity | Condition |
| --- | --- | --- |
| \`DEMO_BAD\` | critical | The demo row states its condition |
`;

const GRILL = `# Grill: demo

### Q1. How is the tool split?

**Answer.** Into a checker and a report.

**Change.** The report became an object.

### Q2. Where do contracts live?

**Answer.** Under the specification directory.

**Change.** Discovery reads that directory.

### Q3. How is the log recorded?

**Answer.** One numbered block per question.

**Change.** The log is checked mechanically.
`;

const MANIFEST = '{\n  "name": "demo",\n  "version": "0.0.0"\n}\n';

function cleanFiles(overrides = {}) {
  return {
    'package.json': MANIFEST,
    'principles.md': CLEAN,
    'specs/demo/grill.md': GRILL,
    'specs/demo/contracts/principles.md': CONTRACT,
    ...overrides,
  };
}

function treeWith(overrides = {}) {
  return createMemoryTree(cleanFiles(overrides));
}

function without(key) {
  const files = cleanFiles();
  delete files[key];
  return files;
}

const pairs = (findings) => findings.map((finding) => [finding.code, finding.line]);

function replaced(fixture, from, to) {
  const text = fixture.replace(from, to);
  assert.notEqual(text, fixture, `fixture replacement "${from}" did not apply`);
  return text;
}

function lineOf(text, needle) {
  const index = text.split('\n').findIndex((line) => line.includes(needle));
  assert.notEqual(index, -1, `fixture is missing "${needle}"`);
  return index + 1;
}

function onlyViolation(findings, number, id) {
  const found = findings.filter((finding) => finding.code === 'PRINCIPLE_VIOLATED');
  assert.equal(found.length, 1, JSON.stringify(findings, null, 2));
  assert.match(found[0].message, new RegExp(`^principle ${number} \\(`));
  assert.ok(
    found[0].message.includes(`— ${id} —`),
    `message does not name ${id}: ${found[0].message}`,
  );
  return found[0];
}

function rulesText(count) {
  const lines = ['# Principles'];
  for (let number = 1; number <= count; number += 1) {
    lines.push('');
    lines.push(`${number}. **Rule ${number}** — states rule ${number}.`);
    lines.push('   Check: mechanical no-dependencies');
  }
  return `${lines.join('\n')}\n`;
}

// Every file of this repository, read through the tree port in the test only.
const SKIPPED_DIRS = new Set(['.git', 'node_modules', 'dist', 'build']);

function repositoryFiles() {
  const files = {};
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) {
        continue;
      }
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRS.has(entry.name)) {
          walk(full);
        }
      } else if (entry.isFile()) {
        files[path.relative(ROOT, full).split(path.sep).join('/')] = readFileSync(full, 'utf8');
      }
    }
  };
  walk(ROOT);
  return files;
}

cases("a clean principles.md against a clean repository produces no finding (+2)", {
  "a clean principles.md against a clean repository produces no finding": () => {
  assert.deepEqual(checkPrinciples({ text: CLEAN, tree: treeWith() }), []);
},
  "PRINCIPLES_MISSING: absent or empty text, at no line": () => {
  for (const text of [undefined, null, '', '  \n\n']) {
    assert.deepEqual(pairs(checkPrinciples({ text })), [['PRINCIPLES_MISSING', null]]);
  }
},
  "PRINCIPLE_COUNT: fewer than five or more than nine rules": () => {
  assert.deepEqual(pairs(checkPrinciples({ text: rulesText(4) })), [['PRINCIPLE_COUNT', null]]);
  assert.deepEqual(pairs(checkPrinciples({ text: rulesText(10) })), [['PRINCIPLE_COUNT', null]]);
  assert.deepEqual(checkPrinciples({ text: rulesText(5) }), []);
  assert.deepEqual(checkPrinciples({ text: rulesText(9) }), []);
},
});

test('the real principles.md and a tree of this repository produce no finding', { skip: SPEC_MISSING || false }, () => {
  const text = readFileSync(REAL_PRINCIPLES, 'utf8');
  // This checkout has no assets/ yet, so the bundled template set and the agent
  // instruction file are added literally: the product installs exactly these
  // files, and none of them may fire spec-root.
  const files = repositoryFiles();
  files['assets/agents/review.md'] = '# Review agent\n\nRead the diff and report.\n';
  files['assets/templates/intent.md'] = '# Intent template\n';
  files['assets/templates/architecture.md'] = '# Architecture template\n';
  files['assets/templates/tasks.md'] = '# Tasks template\n';
  files['assets/templates/grill.md'] = '# Grill template\n';
  files['assets/templates/contracts/example.md'] = '# Contract template\n';
  const tree = createMemoryTree(files);
  assert.deepEqual(checkPrinciples({ text, tree }), []);
});



// Item F of the lifecycle cleanup: PowerShell and a plain keyboard write a hyphen, not the em dash.
// The three write one grammar, and a register whose separator is the "wrong" one is not empty.
cases("a rule line accepts an em dash, a hyphen and a double hyphen as one separator (+2)", {
  "a rule line accepts an em dash, a hyphen and a double hyphen as one separator": () => {
  for (const separator of ['\u2014', '-', '--']) {
    const text = rulesText(9).replace(/ \u2014 /g, ` ${separator} `);
    assert.equal(parseRules(text).length, 9, `the ${JSON.stringify(separator)} separator reads nine rules`);
    assert.deepEqual(pairs(checkPrinciples({ text })), [], `and produces no finding`);
  }
},
  "PRINCIPLE_COUNT names the separator when it parsed no rule at all": () => {
  const text = rulesText(9).replace(/ \u2014 /g, ' : ');
  const finding = checkPrinciples({ text }).find((entry) => entry.code === 'PRINCIPLE_COUNT');

  assert.ok(finding, 'a register the grammar cannot read is still a count finding');
  assert.match(finding.message, /a rule line reads/);
  assert.match(finding.message, /em dash, a hyphen or a double hyphen/);
},
  "PRINCIPLE_NO_CHECK: a rule block without a Check line, at the rule line": () => {
  const text = replaced(CLEAN, '   Check: mechanical no-dependencies\n', '');
  assert.deepEqual(pairs(checkPrinciples({ text })), [
    ['PRINCIPLE_NO_CHECK', lineOf(CLEAN, '1. **No runtime dependencies**')],
  ]);
},
});



cases("PRINCIPLE_UNKNOWN_CHECK: a mechanical id outside the registry (+2)", {
  "PRINCIPLE_UNKNOWN_CHECK: a mechanical id outside the registry": () => {
  const text = replaced(CLEAN, 'mechanical no-dependencies', 'mechanical made-up-check');
  assert.deepEqual(pairs(checkPrinciples({ text })), [
    ['PRINCIPLE_UNKNOWN_CHECK', lineOf(CLEAN, 'Check: mechanical no-dependencies')],
  ]);
},
  "PRINCIPLE_UNKNOWN_CHECK: a review rule with no question": () => {
  const text = replaced(CLEAN, 'Check: mechanical language-boundaries', 'Check: review');
  assert.deepEqual(pairs(checkPrinciples({ text })), [
    ['PRINCIPLE_UNKNOWN_CHECK', lineOf(CLEAN, 'Check: mechanical language-boundaries')],
  ]);
},
  "the grammar is validated without a tree and the mechanical checks are skipped": () => {
  // The clean text names a missing package.json, a missing log and everything
  // else, yet without a tree only the grammar is judged.
  assert.deepEqual(checkPrinciples({ text: CLEAN }), []);
  const broken = replaced(CLEAN, 'mechanical no-dependencies', 'mechanical made-up-check');
  assert.deepEqual(pairs(checkPrinciples({ text: broken })), [
    ['PRINCIPLE_UNKNOWN_CHECK', lineOf(CLEAN, 'Check: mechanical no-dependencies')],
  ]);
},
});



cases("parseRules reads the real rules: numbers, titles, statements and checks (+2)", {
  "parseRules reads the real rules: numbers, titles, statements and checks": () => {
  const rules = parseRules(readFileSync(REAL_PRINCIPLES, 'utf8'));
  assert.equal(rules.length, 9);
  assert.deepEqual(
    rules.map((rule) => rule.number),
    [1, 2, 3, 4, 5, 6, 7, 8, 9],
  );
  assert.deepEqual(
    rules.map((rule) => rule.line),
    [7, 10, 13, 17, 21, 25, 29, 36, 41],
  );
  assert.equal(rules[0].title, 'Zero runtime dependencies');
  assert.deepEqual(rules[0].check, { kind: 'mechanical', value: 'no-dependencies' });
  assert.equal(rules[3].title, 'Requirements describe observable behaviour');
  assert.equal(
    rules[3].statement,
    'a criterion states what a user or a caller can observe, never a function, a module or a data structure.',
  );
  assert.deepEqual(
    rules.filter((rule) => rule.check?.kind === 'mechanical').map((rule) => rule.check.value),
    ['no-dependencies', 'no-provenance', 'grilled-log', 'error-conditions', 'spec-root', 'language-boundaries'],
  );
  assert.equal(rules.filter((rule) => rule.check?.kind === 'review').length, 3);
},
  "the six mechanical checks are exactly the closed registry": () => {
  assert.deepEqual([...MECHANICAL_CHECKS], [
    'no-dependencies',
    'no-provenance',
    'grilled-log',
    'error-conditions',
    'spec-root',
    'language-boundaries',
  ]);
  assert.equal(new Set(MECHANICAL_CHECKS).size, 6);
  assert.equal(Object.isFrozen(MECHANICAL_CHECKS), true);
},
  "no-dependencies: a declared dependency fires principle 1": () => {
  const tree = treeWith({
    'package.json': '{\n  "name": "demo",\n  "dependencies": { "left-pad": "1.0.0" }\n}\n',
  });
  const violation = onlyViolation(checkPrinciples({ text: CLEAN, tree }), 1, 'no-dependencies');
  assert.equal(violation.line, lineOf(CLEAN, '1. **No runtime dependencies**'));
  assert.match(violation.message, /package\.json declares dependencies/);
},
});

test('the forbidden-name list is data in the contract, read at call time', { skip: LIVE_CONTRACT.missing || false }, () => {
  assert.equal(Array.isArray(FORBIDDEN_NAMES), false);
  assert.equal(Object.isFrozen(FORBIDDEN_NAMES), true);
  assert.equal(FORBIDDEN_NAMES.file, 'contracts/principles.md');

  const names = readForbiddenNames(LIVE_CONTRACT.text);
  assert.equal(names.length, 6);
  assert.equal(new Set(names).size, 6);
  for (const name of names) {
    assert.ok(name.length > 0 && name === name.trim());
  }

  // Not one name is typed in the checker's own source.
  const source = readFileSync(SELF_SOURCE, 'utf8');
  for (const name of names) {
    assert.equal(source.includes(name), false, `the source types the forbidden name "${name}"`);
  }

  assert.equal(names.includes(FIXTURE_NAME), false);
  assert.deepEqual(readForbiddenNames('# no list here\n'), []);
  assert.deepEqual(readForbiddenNames(undefined), []);
});



cases("no-provenance: the scan follows the list the contract carries (+2)", {
  "no-provenance: the scan follows the list the contract carries": () => {
  const tree = treeWith({ 'src/tool.js': `// built on ${FIXTURE_NAME}\n` });
  const violation = onlyViolation(checkPrinciples({ text: CLEAN, tree }), 2, 'no-provenance');
  assert.equal(violation.line, lineOf(CLEAN, '2. **No external toolkit is named**'));
  assert.ok(violation.message.includes('src/tool.js:1'));
},
  "no-provenance: the contract and the packaging test hold the names as data": () => {
  const tree = treeWith({
    // The contract file already carries the name; the packaging test asserts the
    // list. Neither may trip the scan.
    'test/packaging.test.js': `const name = "${FIXTURE_NAME}";\n`,
  });
  assert.deepEqual(checkPrinciples({ text: CLEAN, tree }), []);
},
  "grilled-log: a missing log fires principle 3": () => {
  const tree = createMemoryTree(without('specs/demo/grill.md'));
  const violation = onlyViolation(checkPrinciples({ text: CLEAN, tree }), 3, 'grilled-log');
  assert.ok(violation.message.includes('specs/demo/grill.md does not exist'));
},
});



cases("grilled-log: fewer than three answered questions fires principle 3 (+2)", {
  "grilled-log: fewer than three answered questions fires principle 3": () => {
  const short = GRILL.slice(0, GRILL.indexOf('### Q3.'));
  const tree = treeWith({ 'specs/demo/grill.md': short });
  const violation = onlyViolation(checkPrinciples({ text: CLEAN, tree }), 3, 'grilled-log');
  assert.ok(violation.message.includes('fewer than three'));
},
  "error-conditions: an empty condition fires principle 4": () => {
  const bad = `# Bad contract

## Errors

| Code | Severity | Condition |
| --- | --- | --- |
| \`BAD_CODE\` | critical |  |
`;
  const tree = treeWith({ 'specs/demo/contracts/bad.md': bad });
  const violation = onlyViolation(checkPrinciples({ text: CLEAN, tree }), 4, 'error-conditions');
  assert.ok(violation.message.includes('specs/demo/contracts/bad.md:7'));
  assert.ok(violation.message.includes('BAD_CODE'));
},
  "spec-root: agent assets and the bundled template set are never artifacts": () => {
  const tree = treeWith({
    '.opencode/agents/review.md': '# Review agent\n',
    '.claude/skills/speclevel/SKILL.md': '# Speclevel skill\n',
    'assets/agents/review.md': '# Review agent\n',
    'assets/templates/intent.md': '# Intent template\n',
  });
  assert.deepEqual(checkPrinciples({ text: CLEAN, tree }), []);
},
});



cases("spec-root: intent.md outside the roots fires principle 5 (+2)", {
  "spec-root: intent.md outside the roots fires principle 5": () => {
  const tree = treeWith({ 'docs/intent.md': '# Intent\n' });
  const violation = onlyViolation(checkPrinciples({ text: CLEAN, tree }), 5, 'spec-root');
  assert.ok(violation.message.includes('docs/intent.md'));
},
  "spec-root: two artifacts outside the roots fire principle 5": () => {
  const tree = treeWith({
    'docs/tasks.md': '# Tasks\n',
    'docs/grill.md': '# Grill\n',
  });
  const violation = onlyViolation(checkPrinciples({ text: CLEAN, tree }), 5, 'spec-root');
  assert.ok(violation.message.includes('docs/tasks.md'));
},
  "spec-root: a single artifact of any kind outside the roots fires principle 5": () => {
  for (const file of ['docs/tasks.md', 'docs/review.md']) {
    const tree = treeWith({ [file]: '# Doc\n' });
    const violation = onlyViolation(checkPrinciples({ text: CLEAN, tree }), 5, 'spec-root');
    assert.ok(violation.message.includes(file), violation.message);
  }
},
});



cases("spec-root: an artifact beside contracts/ outside the roots fires principle 5 (+2)", {
  "spec-root: an artifact beside contracts/ outside the roots fires principle 5": () => {
  const tree = treeWith({
    'docs/architecture.md': '# Architecture\n',
    'docs/contracts/api.md': '# API contract\n',
  });
  const violation = onlyViolation(checkPrinciples({ text: CLEAN, tree }), 5, 'spec-root');
  assert.ok(violation.message.includes('docs/architecture.md'));
},
  "spec-root: a non-empty contracts directory outside the roots fires principle 5": () => {
  const tree = treeWith({ 'docs/contracts/api.md': '# API contract\n' });
  const violation = onlyViolation(checkPrinciples({ text: CLEAN, tree }), 5, 'spec-root');
  assert.ok(violation.message.includes('docs/contracts/'));
},
  "spec-root: an artifact under a dot-directory outside the allowlist fires principle 5": () => {
  const tree = treeWith({ '.mystery/review.md': '# Review agent\n' });
  const violation = onlyViolation(checkPrinciples({ text: CLEAN, tree }), 5, 'spec-root');
  assert.ok(violation.message.includes('.mystery/review.md'));
},
});



cases("spec-root: a specification under the test fixture tree is data, not a finding (+2)", {
  "spec-root: a specification under the test fixture tree is data, not a finding": () => {
  const intent = `---\nstatus: draft\n---\n\n# Intent\n\n## Scope\n\nA fixture input, never a specification of this project.\n`;
  const tree = treeWith({ 'test/fixtures/one/specs/demo/intent.md': intent });
  assert.deepEqual(checkPrinciples({ text: CLEAN, tree }), []);
},
  "spec-root: the fixture exemption does not cover a directory outside the roots": () => {
  const tree = treeWith({
    'test/fixtures/one/specs/demo/intent.md': '# Intent\n',
    'docs/tasks.md': '# Tasks\n',
  });
  const violation = onlyViolation(checkPrinciples({ text: CLEAN, tree }), 5, 'spec-root');
  assert.ok(violation.message.includes('docs/tasks.md'), violation.message);
},
  "error-conditions: an empty condition in a fixture contract is data": () => {
  const bad = `# Bad fixture contract

## Errors

| Code | Severity | Condition |
| --- | --- | --- |
| \`FIXTURE_BAD\` | critical |  |
`;
  const tree = treeWith({ 'test/fixtures/one/specs/demo/contracts/bad.md': bad });
  assert.deepEqual(checkPrinciples({ text: CLEAN, tree }), []);
},
});



cases("language-boundaries: Cyrillic outside the exemptions fires principle 6 (+2)", {
  "language-boundaries: Cyrillic outside the exemptions fires principle 6": () => {
  const char = String.fromCodePoint(0x0410);
  const tree = treeWith({ 'src/ru.js': `const greeting = "${char}";\n` });
  const violation = onlyViolation(checkPrinciples({ text: CLEAN, tree }), 6, 'language-boundaries');
  assert.ok(violation.message.includes('src/ru.js:1'));
},
  "language-boundaries: the two localised files and the worked example are exempt": () => {
  const char = String.fromCodePoint(0x0410);
  const tree = treeWith({
    'README.ru.md': `${char}\n`,
    'docs/idea.ru.md': `${char}\n`,
    'examples/todo-cli/README.md': `${char}\n`,
  });
  assert.deepEqual(checkPrinciples({ text: CLEAN, tree }), []);
},
  "language-boundaries: every Russian wish original under docs/ is exempt": () => {
  const char = String.fromCodePoint(0x0410);
  const tree = treeWith({ 'docs/idea-task-lanes.ru.md': `${char}\n` });
  assert.deepEqual(checkPrinciples({ text: CLEAN, tree }), []);
},
});



cases("language-boundaries: a Cyrillic file outside docs/*.ru.md is still reported (+2)", {
  "language-boundaries: a Cyrillic file outside docs/*.ru.md is still reported": () => {
  const char = String.fromCodePoint(0x0410);
  const inDocs = treeWith({ 'docs/notes.md': `${char}\n` });
  const outsideDocs = treeWith({ 'src/bad.ru.js': `${char}\n` });
  const inDocsViolation = onlyViolation(checkPrinciples({ text: CLEAN, tree: inDocs }), 6, 'language-boundaries');
  const outsideDocsViolation = onlyViolation(checkPrinciples({ text: CLEAN, tree: outsideDocs }), 6, 'language-boundaries');
  assert.ok(inDocsViolation.message.includes('docs/notes.md:1'), inDocsViolation.message);
  assert.ok(outsideDocsViolation.message.includes('src/bad.ru.js:1'), outsideDocsViolation.message);
},
  "language-boundaries: the fixture tree is not exempt from the language scan": () => {
  const char = String.fromCodePoint(0x0410);
  const tree = treeWith({ 'test/fixtures/x.md': `${char}\n` });
  const violation = onlyViolation(checkPrinciples({ text: CLEAN, tree }), 6, 'language-boundaries');
  assert.ok(violation.message.includes('test/fixtures/x.md:1'), violation.message);
},
  "findings come sorted by line (null first), then code": () => {
  const text = replaced(rulesText(4), '   Check: mechanical no-dependencies\n', '');
  assert.deepEqual(pairs(checkPrinciples({ text })), [
    ['PRINCIPLE_COUNT', null],
    ['PRINCIPLE_NO_CHECK', lineOf(text, '1. **Rule 1**')],
  ]);
},
});



cases("severity comes from the catalogue and the file argument is reported (+2)", {
  "severity comes from the catalogue and the file argument is reported": () => {
  const [missing] = checkPrinciples({ text: '', file: 'docs/principles.md' });
  assert.equal(missing.file, 'docs/principles.md');
  assert.equal(missing.severity, severityOf('PRINCIPLES_MISSING'));
  assert.equal(severityOf('PRINCIPLES_MISSING'), 'warn');
  assert.equal(severityOf('PRINCIPLE_COUNT'), 'warn');
  assert.equal(severityOf('PRINCIPLE_NO_CHECK'), 'critical');
  assert.equal(severityOf('PRINCIPLE_UNKNOWN_CHECK'), 'critical');
  assert.equal(severityOf('PRINCIPLE_VIOLATED'), 'critical');
},
  "PRINCIPLE_PLACEHOLDER names a rule whose statement is still an unfilled slot": () => {
  const text = TWO_RULES.replace('the second rule.', 'NEEDS CLARIFICATION: the second rule.');
  const [finding] = checkPrinciples({ text }).filter((item) => item.code === 'PRINCIPLE_PLACEHOLDER');

  assert.equal(finding.line, 6);
  assert.equal(severityOf('PRINCIPLE_PLACEHOLDER'), 'warn');
  assert.match(finding.message, /NEEDS CLARIFICATION/);
},
  "CONSTITUTION_UNANSWERED judges the plan against the rules it answers": () => {
  assert.equal(severityOf('CONSTITUTION_UNANSWERED'), 'warn');

  const missing = checkConstitution({ tasks: '# Tasks\n', principles: TWO_RULES });
  assert.deepEqual(missing.map((finding) => [finding.code, finding.line]), [['CONSTITUTION_UNANSWERED', null]]);

  // A plan that answers every rule passes, whether by `pass` or by a reasoned `waived`.
  assert.deepEqual(
    checkConstitution({ tasks: planWith('- 1. pass\n- 2. pass'), principles: TWO_RULES }),
    [],
  );
  assert.deepEqual(
    checkConstitution({ tasks: planWith('- 1. pass\n- 2. waived: not applicable here'), principles: TWO_RULES }),
    [],
  );

  // A rule left out is unanswered at no line.
  assert.deepEqual(
    checkConstitution({ tasks: planWith('- 1. pass'), principles: TWO_RULES })
      .map((finding) => [finding.code, finding.line]),
    [['CONSTITUTION_UNANSWERED', null]],
  );

  // An id the register does not define is reported on its own line.
  const unknown = checkConstitution({ tasks: planWith('- 1. pass\n- 2. pass\n- 9. pass'), principles: TWO_RULES });
  assert.equal(unknown.length, 1);
  assert.match(unknown[0].message, /rule 9/);
  assert.equal(unknown[0].line, 15);

  // A `waived` with no reason is not an answer.
  const noReason = checkConstitution({ tasks: planWith('- 1. pass\n- 2. waived:'), principles: TWO_RULES });
  assert.equal(noReason.length, 1);
  assert.match(noReason[0].message, /waived without a reason/);

  // A `pass` may carry its reason, which is still a `pass`; an empty one is not an answer.
  assert.deepEqual(
    checkConstitution({
      tasks: planWith('- 1. pass: the rule does not apply here\n- 2. pass'),
      principles: TWO_RULES,
    }),
    [],
  );
  const emptyPass = checkConstitution({ tasks: planWith('- 1. pass:\n- 2. pass'), principles: TWO_RULES });
  assert.equal(emptyPass.length, 1);
  assert.match(emptyPass[0].message, /rule 1/);

  // A project without principles.md keeps its behaviour.
  assert.deepEqual(checkConstitution({ tasks: planWith('- 1. pass'), principles: null }), []);
},
});

const TWO_RULES = `# Principles

1. **One** — the first rule.
   Check: review Is the first rule kept?

2. **Two** — the second rule.
   Check: review Is the second rule kept?
`;

function planWith(body) {
  return `# Tasks

- [ ] 1. One
  - Files: \`a.js\`
  - Outputs: \`a.js\`
  - Inputs: none
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

## Constitution Check

${body}
`;
}



// A register that predates the six-rule template keeps working: the grammar accepts five to nine
// rules, so a nine-rule project needs no change and a plan that answers all nine is complete.
cases("a nine-rule register and a nine-line Constitution Check still pass untouched (+2)", {
  "a nine-rule register and a nine-line Constitution Check still pass untouched": () => {
  const nine = rulesText(9);
  assert.equal(parseRules(nine).length, 9, 'the grammar reads the nine-rule register');
  const answers = Array.from({ length: 9 }, (_, index) => `- ${index + 1}. pass`).join('\n');
  assert.deepEqual(checkConstitution({ tasks: planWith(answers), principles: nine }), []);
},
  "the (light) marker is read into the rule record, never into the title": () => {
  const rules = parseRules(MARKED);
  assert.equal(rules.length, 6);
  assert.deepEqual(rules.map((rule) => rule.light), [true, false, true, true, false, false]);
  assert.equal(rules[0].title, 'Dependencies');
  assert.equal(rules[0].statement, 'the project keeps one dependency.');
  assert.equal(rules[1].title, 'Permissions and roles');
},
  "the shipped register marks exactly three rules light": () => {
  const rules = parseRules(readFileSync(path.join(ROOT, 'assets', 'templates', 'principles.md'), 'utf8'));
  assert.deepEqual(rules.map((rule) => rule.light), [true, false, true, true, false, false]);
},
});

// The shipped floor: rules 1, 3 and 4 carry `(light)`, the other three stay heavy-only.
const MARKED = `# Principles

1. **Dependencies** (light) — the project keeps one dependency.
   Check: review Does the change add a dependency this project has not agreed to keep?

2. **Permissions and roles** — each caller acts in one role.
   Check: review Does the change let a caller do what its role does not allow?

3. **Error conditions** (light) — every error names its condition.
   Check: review Does every error state the condition that raises it?

4. **State transitions** (light) — every state move names its event.
   Check: review Does the change reach a state without naming the event that moves it there?

5. **Budgets** — the project has measured budgets.
   Check: review Does the change stay inside them?

6. **Rollout and rollback** — every change rolls back.
   Check: review Can this change be rolled back?
`;



test('an unwritten Constitution Check is one finding naming the block, and the template ships no placeholder marker', () => {
  const missing = checkConstitution({ tasks: planWith(''), principles: MARKED });
  assert.equal(missing.length, 1);
  assert.equal(missing[0].code, 'CONSTITUTION_UNANSWERED');
  assert.match(missing[0].message, /Constitution Check/);
  const template = readFileSync(path.join(ROOT, 'assets', 'templates', 'tasks.md'), 'utf8');
  const section = template.slice(template.indexOf('## Constitution Check'));
  const lines = section.split(/\r?\n/).filter((line) => /^\s*-\s*\d+\.\s/.test(line));
  assert.ok(lines.length > 0, 'the template carries the rule answer lines');
  for (const line of lines) {
    assert.doesNotMatch(line, /<[^<>]+>/, 'a shipped answer line carries no placeholder marker');
  }
  const answers = checkConstitution({
    tasks: template,
    principles: readFileSync(path.join(ROOT, 'assets', 'templates', 'principles.md'), 'utf8'),
  });
  assert.ok(answers.length <= 1, `the fresh template reports at most one finding, got ${answers.length}`);
  if (answers.length === 1) {
    assert.match(answers[0].message, /Constitution Check/);
  }
});

cases("a light lane answers only the marked rules, and a heavy lane answers all of them (+1)", {
  "a light lane answers only the marked rules, and a heavy lane answers all of them": () => {
  const floor = '- 1. pass\n- 3. pass\n- 4. pass';

  // The light plan answering the three marked rules passes.
  assert.deepEqual(checkConstitution({ tasks: planWith(floor), principles: MARKED, lane: 'light' }), []);

  // An answer to a rule the light lane does not require is accepted and produces nothing.
  assert.deepEqual(
    checkConstitution({
      tasks: planWith(`${floor}\n- 2. pass\n- 5. waived: measured by the harness`),
      principles: MARKED,
      lane: 'light',
    }),
    [],
  );

  // The same plan on the heavy lane leaves the three unmarked rules unanswered.
  const heavy = checkConstitution({ tasks: planWith(floor), principles: MARKED, lane: 'heavy' });
  assert.deepEqual(heavy.map((finding) => finding.message), [
    'rule 2 is not answered in the Constitution Check, which a heavy specification requires',
    'rule 5 is not answered in the Constitution Check, which a heavy specification requires',
    'rule 6 is not answered in the Constitution Check, which a heavy specification requires',
  ]);
},
  "a light lane reports the marked rule it leaves out, naming the lane": () => {
  const [finding] = checkConstitution({
    tasks: planWith('- 1. pass\n- 3. pass'),
    principles: MARKED,
    lane: 'light',
  });
  assert.equal(finding.code, 'CONSTITUTION_UNANSWERED');
  assert.equal(finding.line, null);
  assert.equal(
    finding.message,
    'rule 4 is not answered in the Constitution Check, which a light specification requires',
  );
},
  "a light lane reports an empty marked rule answer and a heavy-only rule is not required": () => {
  const empty = checkConstitution({
    tasks: planWith('- 1. pass\n- 3. pass\n- 4. waived:'),
    principles: MARKED,
    lane: 'light',
  });
  assert.equal(empty.length, 1);
  assert.equal(empty[0].code, 'CONSTITUTION_UNANSWERED');
  assert.match(empty[0].message, /rule 4 is waived without a reason/);

  // A register with no `(light)` rule leaves the light lane nothing to answer.
  assert.deepEqual(
    checkConstitution({ tasks: planWith(''), principles: TWO_RULES, lane: 'light' }),
    [],
  );
  // The heavy lane still demands the section and every rule.
  const heavy = checkConstitution({ tasks: planWith('- 1. pass\n- 2. pass'), principles: TWO_RULES, lane: 'heavy' });
  assert.deepEqual(heavy, []);
  const missing = checkConstitution({ tasks: planWith(''), principles: TWO_RULES, lane: 'heavy' });
  assert.equal(missing[0].code, 'CONSTITUTION_UNANSWERED');
},
});
