import { test } from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';

import {
  createReport,
  addSpecResult,
  addGlobalFindings,
  makeFinding,
  sortReport,
  summarize,
} from '../src/findings.js';
import { renderText } from '../src/render/text.js';
import { renderJson } from '../src/render/json.js';

function sampleReport() {
  const report = createReport('0.1.0');
  addSpecResult(report, 'specs/store-admin', [
    makeFinding('TASK_NO_TYPE', 'tasks.md', 12, 'task 3 has no _Type_ line'),
    makeFinding('TASK_DUP_NUMBER', 'tasks.md', 23, 'task number 3 repeats'),
    makeFinding('INTENT_VAGUE_TERM', 'intent.md', 7, 'vague term "several" without a number'),
  ], { status: 'grilled', tasks: 12 });
  addSpecResult(report, 'specs/billing', [
    makeFinding('SPEC_EMPTY', 'intent.md', null, 'no specification artifact'),
  ], { tasks: 4 });
  addGlobalFindings(report, [
    makeFinding('REF_UNKNOWN_SPEC', 'README.md', 5, 'unknown spec reference'),
  ]);
  return sortReport(report);
}

const EXPECTED_TEXT = [
  'specs/billing',
  'intent.md SPEC_EMPTY no specification artifact',
  '',
  'specs/store-admin',
  'tasks.md:23 TASK_DUP_NUMBER task number 3 repeats',
  'tasks.md:12 TASK_NO_TYPE task 3 has no _Type_ line',
  'intent.md:7 INTENT_VAGUE_TERM vague term "several" without a number',
  '',
  '<project>',
  'README.md:5 REF_UNKNOWN_SPEC unknown spec reference',
  '',
  '2 specs, 2 critical, 2 warn, 1 info',
].join('\n');

cases("renderText emits the exact contract lines for a two-spec report with a global bucket (+2)", {
  "renderText emits the exact contract lines for a two-spec report with a global bucket": () => {
  assert.equal(renderText(sampleReport()), EXPECTED_TEXT);
},
  "renderText ends cleanly and carries no ANSI escapes by default": () => {
  const report = sampleReport();
  const text = renderText(report);

  assert.ok(!text.endsWith('\n'));
  assert.ok(!text.includes('\n\n\n'));
  assert.ok(!text.includes('\u001b'));
  assert.equal(renderText(report, { color: false }), text);
},
  "renderText closes with exactly one summary line from the report counters": () => {
  const report = sampleReport();
  const { specs, critical, warn, info } = report.summary;
  const lines = renderText(report).split('\n');

  assert.equal(lines.at(-1), `${specs} specs, ${critical} critical, ${warn} warn, ${info} info`);
  assert.equal(lines.at(-1), '2 specs, 2 critical, 2 warn, 1 info');
  assert.equal(lines.filter((line) => line.endsWith(' info')).length, 1);
},
});



cases("renderText groups a specification block critical, then warn, then info (+2)", {
  "renderText groups a specification block critical, then warn, then info": () => {
  const lines = renderText(sampleReport()).split('\n');
  const critical = lines.indexOf('tasks.md:23 TASK_DUP_NUMBER task number 3 repeats');
  const warn = lines.indexOf('tasks.md:12 TASK_NO_TYPE task 3 has no _Type_ line');
  const info = lines.indexOf('intent.md:7 INTENT_VAGUE_TERM vague term "several" without a number');

  assert.ok(critical !== -1 && warn !== -1 && info !== -1);
  assert.ok(critical < warn && warn < info);
},
  "renderText prints a null line as <file> <CODE> <message>": () => {
  const report = createReport('0.1.0');
  addSpecResult(report, 'specs/x', [
    makeFinding('SPEC_EMPTY', 'intent.md', null, 'no artifact'),
  ], {});
  assert.deepEqual(renderText(report).split('\n'), [
    'specs/x',
    'intent.md SPEC_EMPTY no artifact',
    '',
    '1 specs, 0 critical, 1 warn, 0 info',
  ]);
},
  "renderText omits the global block when it holds no findings": () => {
  const report = createReport('0.1.0');
  addSpecResult(report, 'specs/x', [
    makeFinding('SPEC_EMPTY', 'intent.md', null, 'no artifact'),
  ], {});
  assert.ok(!renderText(report).includes('<project>'));
},
});



cases("renderText still prints the heading of a checked specification with no findings (+2)", {
  "renderText still prints the heading of a checked specification with no findings": () => {
  const report = createReport('0.1.0');
  addSpecResult(report, 'specs/clean', [], { tasks: 3 });
  assert.equal(renderText(report), 'specs/clean\n\n1 specs, 0 critical, 0 warn, 0 info');
},
  "renderJson is a single line wrapping the report unchanged": () => {
  const report = sampleReport();
  const json = renderJson(report);

  assert.ok(!json.includes('\n'));
  assert.ok(!json.endsWith('\n'));

  const parsed = JSON.parse(json);
  assert.deepEqual(Object.keys(parsed), ['event', 'report']);
  assert.equal(parsed.event, 'report');
  assert.deepEqual(Object.keys(parsed.report), Object.keys(report));
  assert.deepEqual(parsed.report, report);
},
  "renderJson keeps subset set by the caller, through sort and summarize": () => {
  const report = sampleReport();
  report.subset = { files: ['tasks.md'], only: ['TASK_DUP_NUMBER'] };

  const withSubset = renderJson(report);
  const parsed = JSON.parse(withSubset);
  assert.deepEqual(parsed.report.subset, { files: ['tasks.md'], only: ['TASK_DUP_NUMBER'] });

  sortReport(report);
  summarize(report);

  assert.deepEqual(report.subset, { files: ['tasks.md'], only: ['TASK_DUP_NUMBER'] });
  assert.equal(renderJson(report), withSubset);
},
});



cases("renderJson without subset adds no subset key (+2)", {
  "renderJson without subset adds no subset key": () => {
  const parsed = JSON.parse(renderJson(sampleReport()));
  assert.equal(Object.hasOwn(parsed.report, 'subset'), false);
},
  "renderText names the principle register instead of counting zero specs": () => {
  const report = createReport('0.1.0');
  report.subset = 'principles';
  addGlobalFindings(report, [makeFinding('PRINCIPLE_COUNT', 'principles.md', null, 'too few rules')]);

  assert.match(renderText(report), /^principle register, 0 critical, 1 warn, 0 info$/m);
},
  "renderText collapses three identical findings into one counted line": () => {
  const report = createReport('0.1.0');
  addSpecResult(report, 'specs/x', [
    makeFinding('INTENT_CHECK_UNNAMED', 'intent.md', 41, 'write (check: path > text in the file)'),
    makeFinding('INTENT_CHECK_UNNAMED', 'intent.md', 21, 'write (check: path > text in the file)'),
    makeFinding('INTENT_CHECK_UNNAMED', 'intent.md', 22, 'write (check: path > text in the file)'),
  ], {});
  sortReport(report);

  assert.deepEqual(renderText(report).split('\n'), [
    'specs/x',
    'intent.md INTENT_CHECK_UNNAMED x3 write (check: path > text in the file): lines 21, 22, 41',
    '',
    '1 specs, 0 critical, 3 warn, 0 info',
  ]);
},
});


// The text renderer groups what repeats: one line per file, code and message, with the count and the
// line numbers, so a cell carrying a dozen identical warnings pays for the sentence once.

cases("renderText keeps two codes in one file on two lines, ordered by code (+2)", {
  "renderText keeps two codes in one file on two lines, ordered by code": () => {
  const report = createReport('0.1.0');
  addSpecResult(report, 'specs/x', [
    makeFinding('TASK_NO_TYPE', 'tasks.md', 12, 'task 3 has no _Type_ line'),
    makeFinding('TASK_DUP_NUMBER', 'tasks.md', 23, 'task number 3 repeats'),
  ], {});
  sortReport(report);

  assert.deepEqual(renderText(report).split('\n').slice(1, 3), [
    'tasks.md:23 TASK_DUP_NUMBER task number 3 repeats',
    'tasks.md:12 TASK_NO_TYPE task 3 has no _Type_ line',
  ]);
},
  "renderText never merges findings whose sentences differ": () => {
  const report = createReport('0.1.0');
  addSpecResult(report, 'specs/x', [
    makeFinding('CONSTITUTION_UNANSWERED', 'tasks.md', 12, 'rule 1 is not answered in the Constitution Check'),
    makeFinding('CONSTITUTION_UNANSWERED', 'tasks.md', 14, 'rule 2 is not answered in the Constitution Check'),
  ], {});
  sortReport(report);

  const lines = renderText(report).split('\n').filter((line) => line.includes('CONSTITUTION_UNANSWERED'));
  assert.equal(lines.length, 2, lines.join('\n'));
},
  "renderJson keeps one element per finding while the text groups them": () => {
  const report = createReport('0.1.0');
  addSpecResult(report, 'specs/x', [
    makeFinding('INTENT_CHECK_UNNAMED', 'intent.md', 21, 'write (check: path > text in the file)'),
    makeFinding('INTENT_CHECK_UNNAMED', 'intent.md', 22, 'write (check: path > text in the file)'),
    makeFinding('INTENT_CHECK_UNNAMED', 'intent.md', 41, 'write (check: path > text in the file)'),
  ], {});
  sortReport(report);

  const parsed = JSON.parse(renderJson(report));
  assert.equal(parsed.report.checked[0].findings.length, 3, 'the JSON contract is one element per finding');
  assert.deepEqual(parsed.report, report);
  assert.equal(renderText(report).split('\n').filter((line) => line.includes('INTENT_CHECK_UNNAMED')).length, 1);
},
});



// A specification that rewrites existing files fires TASK_ALREADY_IMPLEMENTED on every open task, and
// its sentences differ on purpose, so the collapse is by code: the text says it once on the first
// triggering task with the count, and the JSON keeps the per-task fact.
cases("renderText prints TASK_ALREADY_IMPLEMENTED once with the count of the tasks it applies to (+1)", {
  "renderText prints TASK_ALREADY_IMPLEMENTED once with the count of the tasks it applies to": () => {
  const report = createReport('0.1.0');
  addSpecResult(report, 'specs/x', [
    makeFinding(
      'TASK_ALREADY_IMPLEMENTED',
      'tasks.md',
      18,
      'task 2 is open and every output it declares already exists: src/b.js',
    ),
    makeFinding(
      'TASK_ALREADY_IMPLEMENTED',
      'tasks.md',
      12,
      'task 1 is open and every output it declares already exists: src/a.js',
    ),
    makeFinding(
      'TASK_ALREADY_IMPLEMENTED',
      'tasks.md',
      24,
      'task 3 is open and every output it declares already exists: src/c.js',
    ),
  ], {});
  sortReport(report);

  assert.deepEqual(renderText(report).split('\n'), [
    'specs/x',
    'tasks.md:12 TASK_ALREADY_IMPLEMENTED 3 tasks declare outputs that already exist',
    '',
    '1 specs, 0 critical, 0 warn, 3 info',
  ]);

  const parsed = JSON.parse(renderJson(report));
  assert.equal(parsed.report.checked[0].findings.length, 3, 'the JSON keeps one entry per task');
  assert.deepEqual(
    parsed.report.checked[0].findings.map((finding) => finding.line),
    [12, 18, 24],
  );
},
  "renderText leaves a single already-implemented task as its own sentence": () => {
  const report = createReport('0.1.0');
  addSpecResult(report, 'specs/x', [
    makeFinding(
      'TASK_ALREADY_IMPLEMENTED',
      'tasks.md',
      12,
      'task 1 is open and every output it declares already exists: src/a.js',
    ),
  ], {});
  sortReport(report);

  assert.deepEqual(renderText(report).split('\n'), [
    'specs/x',
    'tasks.md:12 TASK_ALREADY_IMPLEMENTED task 1 is open and every output it declares already exists: src/a.js',
    '',
    '1 specs, 0 critical, 0 warn, 1 info',
  ]);
},
});
