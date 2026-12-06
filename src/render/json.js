// JSON output for `check` (see specs/speclevel-mvp/contracts/cli.md).
//
// The report is the last line of a newline-delimited stream, so a caller can
// write a stage event before it. `JSON.stringify` emits the object unchanged:
// nothing is added, nothing is dropped, and `report.subset` survives because it
// is part of the report the caller built.

export function renderJson(report) {
  return JSON.stringify({ event: 'report', report });
}
