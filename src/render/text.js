// Human-readable `check` output (see specs/speclevel-mvp/contracts/cli.md).
//
// One block per checked specification: the spec path as a heading, then its
// findings grouped by severity in the order critical, warn, info. The global
// bucket follows under the literal heading `<project>`, and one summary line
// closes the report. Output is plain text by default and deterministic.
//
// A repeated finding is one line, not one per occurrence: the findings that share a file, a code and
// a message collapse into `<file> <CODE> x<n> <message>: lines 1, 2, 3`, so a cell whose plan carries
// a dozen identical warnings pays for the sentence once instead of on every later turn. A group of one
// prints exactly as it always did, and the JSON renderer is untouched — tools still read one element
// per finding.
//
// A finding that restates one specification-level fact per task collapses by code instead, because its
// sentences differ on purpose: `TASK_ALREADY_IMPLEMENTED` fires on every open task whose outputs exist,
// so a specification that rewrites five files carries it five times and never loses it. The text says
// it once, on the first triggering task, with the count it applies to; the JSON keeps one entry per
// task.

import { SEVERITIES } from '../findings.js';

const PROJECT_HEADING = '<project>';

// One sentence for the whole specification, given how many findings the code carries.
const SPECIFICATION_WIDE = Object.freeze({
  TASK_ALREADY_IMPLEMENTED: (count) => `${count} tasks declare outputs that already exist`,
});

export function renderText(report) {
  const blocks = [];

  for (const entry of report.checked) {
    blocks.push([entry.spec, ...findingLines(entry.findings)]);
  }

  if (report.global.length > 0) {
    blocks.push([PROJECT_HEADING, ...findingLines(report.global)]);
  }

  const lines = [];
  for (const block of blocks) {
    if (lines.length > 0) {
      lines.push('');
    }
    lines.push(...block);
  }

  const { specs, critical, warn, info } = report.summary;
  if (lines.length > 0) {
    lines.push('');
  }
  // The rule register is project-level: `--only=principles` judges `principles.md` and counts no
  // specification, so the summary names the register instead of reading "0 specs".
  const subject = report.subset === 'principles' ? 'principle register' : `${specs} specs`;
  lines.push(`${subject}, ${critical} critical, ${warn} warn, ${info} info`);

  return lines.join('\n');
}

function findingLines(findings) {
  const lines = [];
  for (const severity of SEVERITIES) {
    for (const group of groupsOf(findings.filter((finding) => finding.severity === severity))) {
      lines.push(formatGroup(group));
    }
  }
  return lines;
}

// The repeated findings of one severity: one group per file, code and message, ordered by file and
// then by code — the sort no longer carries the line, because a group spans many. A
// specification-wide code drops the message from its key, so every task of the specification lands in
// one group; its sentences are kept in order and the first one stands for a group of one.
function groupsOf(findings) {
  const groups = new Map();
  for (const finding of findings) {
    const hasLine = finding.line !== null && finding.line !== undefined;
    const wide = Object.hasOwn(SPECIFICATION_WIDE, finding.code);
    const key = [finding.file, finding.code, wide ? '' : finding.message, hasLine ? 'line' : 'report'].join('\u0000');
    let group = groups.get(key);
    if (group === undefined) {
      group = {
        file: finding.file,
        code: finding.code,
        message: finding.message,
        wide,
        lines: [],
        count: 0,
      };
      groups.set(key, group);
    }
    group.count += 1;
    if (hasLine) {
      group.lines.push(finding.line);
    }
  }
  for (const group of groups.values()) {
    group.lines.sort((left, right) => left - right);
  }
  return [...groups.values()].sort((left, right) =>
    compareText(left.file, right.file)
    || compareText(left.code, right.code)
    || compareText(left.message, right.message));
}

function compareText(left, right) {
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
}

function formatGroup(group) {
  const { file, code, message, lines, count, wide } = group;
  if (wide === true) {
    const first = lines.length === 0 ? file : `${file}:${lines[0]}`;
    return `${first} ${code} ${count === 1 ? message : SPECIFICATION_WIDE[code](count)}`;
  }
  if (count === 1) {
    return `${lines.length === 0 ? file : `${file}:${lines[0]}`} ${code} ${message}`;
  }
  const tail = lines.length === 0 ? '' : `: lines ${lines.join(', ')}`;
  return `${file} ${code} x${count} ${message}${tail}`;
}
