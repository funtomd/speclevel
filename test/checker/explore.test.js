// The exploration artifact: the four-section grammar, the `explore:` link of a
// specification and the misplaced-file scan
// (`specs/schema-profiles-explore/contracts/exploration.md`, "## Errors").
// Every case is an in-memory tree; nothing touches the disk.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';

import { createMemoryTree } from '../../src/tree.js';
import { PLACEHOLDER_MARKERS } from '../../src/checker/intent.js';
import { EXPLORE_DIR, checkExplore, scanMisplacedExplore } from '../../src/checker/explore.js';

const SLUG = 'store-admin';
const FILE = `${EXPLORE_DIR}/${SLUG}.md`;

const GOOD = [
  '# Exploration: store-admin',
  '',
  '## Question',
  '',
  'What is decided.',
  '',
  '## Options',
  '',
  '| Option | Cost | Risk |',
  '| --- | --- | --- |',
  '| Build it | A day | Nothing |',
  '',
  '## Recommendation',
  '',
  'Build it, because it is cheapest.',
  '',
  '## Read',
  '',
  '- `src/x.js` - why it was read',
  '',
].join('\n');

const codes = (findings) => findings.map((finding) => finding.code);

function check(treeFiles, value = SLUG) {
  return checkExplore({ tree: createMemoryTree(treeFiles), link: value });
}

function lineOf(text, needle) {
  return text.split('\n').indexOf(needle) + 1;
}

cases("a valid exploration file and its link report nothing (+2)", {
  "a valid exploration file and its link report nothing": () => {
  assert.deepEqual(check({ [FILE]: GOOD }), []);
},
  "an absent link checks nothing and reports nothing": () => {
  assert.deepEqual(checkExplore({ tree: createMemoryTree({ [FILE]: GOOD }), link: null }), []);
  assert.deepEqual(checkExplore({ tree: createMemoryTree({ [FILE]: GOOD }) }), []);
  assert.deepEqual(checkExplore(), []);
  assert.deepEqual(checkExplore({}), []);
},
  "a missing heading is one EXPLORE_BAD_SECTION at warn": () => {
  const findings = check({ [FILE]: GOOD.replace('## Read\n', '') });

  assert.deepEqual(codes(findings), ['EXPLORE_BAD_SECTION']);
  assert.equal(findings[0].severity, 'warn');
  assert.equal(findings[0].file, FILE);
  assert.equal(findings[0].line, null);
  assert.match(findings[0].message, /## Read/);
},
});



cases("headings out of order are the same finding, pinned to the offending heading (+2)", {
  "headings out of order are the same finding, pinned to the offending heading": () => {
  const text = GOOD.replace('## Options', '## Swapped')
    .replace('## Recommendation', '## Options')
    .replace('## Swapped', '## Recommendation');
  const findings = check({ [FILE]: text });

  assert.deepEqual(codes(findings), ['EXPLORE_BAD_SECTION']);
  assert.equal(findings[0].severity, 'warn');
  assert.equal(findings[0].line, lineOf(text, '## Recommendation'));
  assert.match(findings[0].message, /out of order/);
},
  "an options table without the Risk column is EXPLORE_BAD_SECTION": () => {
  const text = GOOD.replace('| Option | Cost | Risk |', '| Option | Cost |');
  const findings = check({ [FILE]: text });

  assert.deepEqual(codes(findings), ['EXPLORE_BAD_SECTION']);
  assert.equal(findings[0].severity, 'warn');
  assert.equal(findings[0].line, lineOf(text, '| Option | Cost |'));
  assert.match(findings[0].message, /Risk/);
},
  "an options section with no table is EXPLORE_BAD_SECTION at the section heading": () => {
  const text = GOOD.replace('| Option | Cost | Risk |\n| --- | --- | --- |\n| Build it | A day | Nothing |\n', '');
  const findings = check({ [FILE]: text });

  assert.deepEqual(codes(findings), ['EXPLORE_BAD_SECTION']);
  assert.equal(findings[0].line, lineOf(text, '## Options'));
},
});



cases("every placeholder marker of the shared list is EXPLORE_PLACEHOLDER at its line (+2)", {
  "every placeholder marker of the shared list is EXPLORE_PLACEHOLDER at its line": () => {
  for (const marker of PLACEHOLDER_MARKERS) {
    const line = `Write ${marker} here.`;
    const text = `${GOOD}${line}\n`;
    const findings = check({ [FILE]: text });

    assert.deepEqual(codes(findings), ['EXPLORE_PLACEHOLDER'], marker);
    assert.equal(findings[0].severity, 'critical', marker);
    assert.equal(findings[0].file, FILE, marker);
    assert.equal(findings[0].line, lineOf(text, line), marker);
  }
},
  "a link to a missing exploration file is EXPLORE_LINK_UNKNOWN": () => {
  const findings = check({}, 'missing-one');

  assert.deepEqual(codes(findings), ['EXPLORE_LINK_UNKNOWN']);
  assert.equal(findings[0].severity, 'critical');
  assert.equal(findings[0].file, `${EXPLORE_DIR}/missing-one.md`);
},
  "a slug with an uppercase letter, a dot-dot or a separator is EXPLORE_BAD_SLUG": () => {
  for (const value of ['Store-Admin', '..', '../escape', 'a/b']) {
    const findings = check({}, value);

    assert.deepEqual(codes(findings), ['EXPLORE_BAD_SLUG'], value);
    assert.equal(findings[0].severity, 'critical', value);
  }
},
});



cases("a Markdown file under specs/ carrying all four headings is EXPLORE_INSIDE_SPECS, once each (+2)", {
  "a Markdown file under specs/ carrying all four headings is EXPLORE_INSIDE_SPECS, once each": () => {
  const findings = scanMisplacedExplore({
    tree: createMemoryTree({
      'specs/demo/intent.md': GOOD,
      'specs/other/notes.md': GOOD,
      'specs/demo/architecture.md': GOOD.replace('## Read\n', ''),
      'specs/demo/contracts/core.md': '# Contract\n\n## Scope\n',
    }),
  });

  assert.deepEqual(codes(findings), ['EXPLORE_INSIDE_SPECS', 'EXPLORE_INSIDE_SPECS']);
  assert.deepEqual(findings.map((finding) => finding.file), ['specs/demo/intent.md', 'specs/other/notes.md']);
  assert.equal(findings[0].severity, 'critical');
},
  "a specification file carrying three headings reports nothing": () => {
  assert.deepEqual(
    scanMisplacedExplore({ tree: createMemoryTree({ 'specs/demo/intent.md': GOOD.replace('## Read\n', '') }) }),
    [],
  );
},
  "fenced headings carry nothing: the scan ignores a grammar quote, the link check misses them": () => {
  const quoted = ['# Grammar', '', '```markdown', GOOD, '```', ''].join('\n');
  const unquoted = GOOD;

  assert.deepEqual(scanMisplacedExplore({ tree: createMemoryTree({ 'specs/demo/contracts/exploration.md': quoted }) }), []);
  assert.deepEqual(
    codes(scanMisplacedExplore({ tree: createMemoryTree({ 'specs/demo/contracts/exploration.md': unquoted }) })),
    ['EXPLORE_INSIDE_SPECS'],
  );

  const findings = check({ [FILE]: quoted });
  assert.deepEqual(codes(findings), ['EXPLORE_BAD_SECTION']);
  assert.match(findings[0].message, /missing "## Question", "## Options", "## Recommendation", "## Read"/);
},
});



cases("a placeholder inside a fence is not a placeholder (+1)", {
  "a placeholder inside a fence is not a placeholder": () => {
  const quoted = `${GOOD}\`\`\`markdown\nWrite TODO here.\n\`\`\`\n`;

  assert.deepEqual(check({ [FILE]: quoted }), []);
  assert.deepEqual(codes(check({ [FILE]: `${GOOD}Write TODO here.\n` })), ['EXPLORE_PLACEHOLDER']);
},
  "the scan reads only the specification tree": () => {
  assert.deepEqual(scanMisplacedExplore({ tree: createMemoryTree({ 'explore.md': GOOD }) }), []);
  assert.deepEqual(scanMisplacedExplore({ tree: createMemoryTree({ 'specs/demo/intent.md': '# Intent\n' }) }), []);
  assert.deepEqual(scanMisplacedExplore({}), []);
},
});
