// Human-readable `check` output (see specs/speclevel-mvp/contracts/cli.md).
//
// One block per checked specification: the spec path as a heading, then its
// findings grouped by severity in the order critical, warn, info. The global
// bucket follows under the literal heading `<project>`, and one summary line
// closes the report. Output is plain text by default and deterministic.

import { SEVERITIES } from '../findings.js';

const PROJECT_HEADING = '<project>';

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
    for (const finding of findings) {
      if (finding.severity === severity) {
        lines.push(formatFinding(finding));
      }
    }
  }
  return lines;
}

function formatFinding(finding) {
  const location = finding.line === null || finding.line === undefined
    ? finding.file
    : `${finding.file}:${finding.line}`;
  return `${location} ${finding.code} ${finding.message}`;
}
