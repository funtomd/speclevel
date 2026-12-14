// The incremental mode: `--file` and `--only` run one checker, print only its
// findings and take no lock (Requirement 32). The ordinary `check <spec>` path and
// the `--fail-on` threshold (Requirements 11.1, 11.5 and 25) are driven through the
// same command entry so their exit codes are proven where they are decided.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { performance } from 'node:perf_hooks';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { run } from '../../src/commands/check.js';
import { CliError } from '../../src/exit.js';

const INTENT = `---
status: draft
updated: 2026-12-07
revision: 1
---

# Intent: demo

## Scope

One visible behaviour.

## Non-Goals

Nothing else.

### Requirement 1: A visible answer

#### Acceptance Criteria

1. WHEN the command runs THE TOOL SHALL print the answer (check: test/demo.test.js).
`;

// No wave graph and no `_Type:` line, so the tasks checker owns exactly one warn
// while a full run would also report the missing graph.
const TASKS = `# Tasks: demo

- [ ] 1. Print the answer
  - Files: \`src/demo.js\`
  - Outputs: \`src/demo.js\`
  - Inputs: none
  - The command prints one line.
  - _Requirements: 1.1_
  - _Tests: yes_
`;

function project() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-subset-'));
  const spec = path.join(dir, 'specs', 'demo');
  mkdirSync(spec, { recursive: true });
  writeFileSync(path.join(spec, 'intent.md'), INTENT);
  writeFileSync(path.join(spec, 'tasks.md'), TASKS);
  return dir;
}

// A nested file, creating whatever directories the path needs.
function write(dir, file, text) {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function capture() {
  const lines = [];
  return { lines, out: (text) => lines.push(text) };
}

function lastReport(lines) {
  return JSON.parse(lines[lines.length - 1]).report;
}

async function check(dir, argv) {
  const sink = capture();
  const code = await run('check', argv, { dir, json: true, out: sink.out });
  return { code, lines: sink.lines, report: lastReport(sink.lines) };
}

async function usageError(argv, dir) {
  await assert.rejects(
    () => run('check', argv, { dir, json: true, out: () => {} }),
    (error) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.code, 'E_USAGE');
      assert.equal(error.exit, 2);
      return true;
    },
  );
}

cases("--only=tasks runs one checker, sets subset and reports no graph finding (+2)", {
  "--only=tasks runs one checker, sets subset and reports no graph finding": async () => {
  const dir = project();
  try {
    const { code, report } = await check(dir, ['--only=tasks', 'specs/demo']);
    const codes = report.checked[0].findings.map((finding) => finding.code);

    assert.equal(code, 0);
    assert.equal(report.subset, 'tasks');
    assert.equal(report.checked.length, 1);
    assert.equal(report.checked[0].spec, 'specs/demo');
    assert.ok(codes.includes('TASK_NO_TYPE'));
    assert.equal(codes.some((entry) => entry.startsWith('GRAPH_')), false);
    // The subset validates a draft, because that is when an author runs it.
    assert.equal(report.checked[0].status, 'draft');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--file infers the artifact from the path": async () => {
  const dir = project();
  try {
    const { code, report } = await check(dir, ['--file', 'specs/demo/tasks.md']);

    assert.equal(code, 0);
    assert.equal(report.subset, 'tasks');
    assert.equal(report.checked[0].findings.some((finding) => finding.code === 'TASK_NO_TYPE'), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--file plus a contradicting --only is E_USAGE": async () => {
  const dir = project();
  try {
    await usageError(['--file', 'specs/demo/tasks.md', '--only=graph'], dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("--only refuses a value that is neither frozen nor a lane artifact id (+2)", {
  "--only refuses a value that is neither frozen nor a lane artifact id": async () => {
  const dir = project();
  try {
    // `review` is not frozen, but the bundled `heavy` lane declares it, so it is accepted; a value no
    // lane declares stays `E_USAGE` (`contracts/data-files.md`, "`check --only <value>`").
    await usageError(['--only=teleport', 'specs/demo'], dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--only=amendments runs the amendment checker over the family": async () => {
  const dir = project();
  try {
    write(dir, 'specs/demo/amendments/001-fix.md', '---\nstatus: draft\nrevision: 1\naffects: 1\n---\n');
    const { code, report } = await check(dir, ['--only=amendments', 'specs/demo']);
    const codes = report.checked[0].findings.map((finding) => finding.code);

    assert.equal(report.subset, 'amendments');
    assert.deepEqual(codes, ['AMENDMENT_NO_EVIDENCE']);
    assert.equal(code, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--only=deviations runs the deviation checker over the file": async () => {
  const dir = project();
  try {
    write(
      dir,
      'specs/demo/deviations.md',
      '## D1 \u2014 a different loop shape\n\n- task: 1\n- change: the command now implements Requirement 1\n',
    );
    const { code, report } = await check(dir, ['--only=deviations', 'specs/demo']);
    const codes = report.checked[0].findings.map((finding) => finding.code);

    assert.equal(report.subset, 'deviations');
    assert.deepEqual(codes, ['DEVIATION_OUT_OF_LANE']);
    assert.equal(code, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("--file must name a specification artifact (+2)", {
  "--file must name a specification artifact": async () => {
  const dir = project();
  try {
    writeFileSync(path.join(dir, 'README.md'), '# Demo\n');
    await usageError(['--file', 'README.md'], dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "the incremental mode takes no lock": async () => {
  const dir = project();
  try {
    await check(dir, ['--only=tasks', 'specs/demo']);
    const spec = path.join(dir, 'specs', 'demo');

    assert.equal(existsSync(path.join(spec, '.run.json')), false);
    assert.equal(existsSync(path.join(spec, '.run.jsonl')), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--fail-on raises and lowers the exit code for one warn finding": async () => {
  const dir = project();
  try {
    // The fixture tasks.md declares no _Type, so the tasks checker owns exactly one
    // warn and nothing critical.
    const fallback = await check(dir, ['--only=tasks', 'specs/demo']);
    assert.equal(fallback.report.summary.critical, 0);
    assert.equal(fallback.report.summary.warn, 1);
    assert.equal(fallback.code, 0, 'the default threshold is critical');

    const warn = await check(dir, ['--only=tasks', '--fail-on=warn', 'specs/demo']);
    assert.equal(warn.code, 1, '--fail-on=warn fails on the one warn');

    const none = await check(dir, ['--only=tasks', '--fail-on=none', 'specs/demo']);
    assert.equal(none.code, 0, '--fail-on=none passes whatever the findings');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



// The network-capable builtins a checker must never import, and the walk over the
// static module graph that proves none of them is reachable from the command.
const NETWORK_BUILTINS = new Set(['http', 'https', 'http2', 'net', 'tls', 'dgram']);

function specifiersOf(text) {
  const found = [];
  const patterns = [
    // A static import or export; the specifier always follows `from`, even when the
    // braces are spread over several lines.
    /\bfrom\s+['"]([^'"]+)['"]/g,
    // A side-effect import.
    /^\s*import\s+['"]([^'"]+)['"]/gm,
    // A dynamic import.
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      found.push(match[1]);
    }
  }
  return found;
}

// The module graph reachable from `entry` through relative imports, with the
// network builtins and the bare package specifiers it meets. A bare specifier is a
// dependency the command would have to install — that is where a model client would
// sit, so the test refuses any.
function moduleGraph(entry) {
  const files = [];
  const network = [];
  const bare = [];
  const pending = [path.resolve(entry)];

  while (pending.length > 0) {
    const file = pending.pop();
    if (files.includes(file)) {
      continue;
    }
    files.push(file);
    for (const specifier of specifiersOf(readFileSync(file, 'utf8'))) {
      if (specifier.startsWith('.')) {
        pending.push(path.resolve(path.dirname(file), specifier));
      } else if (specifier.startsWith('node:')) {
        if (NETWORK_BUILTINS.has(specifier.slice('node:'.length))) {
          network.push(specifier);
        }
      } else {
        bare.push(specifier);
      }
    }
  }

  return { files, network, bare };
}

cases("the subset path finishes a 2000-line file under a second and imports no network client (+2)", {
  "the subset path finishes a 2000-line file under a second and imports no network client": async () => {
  const dir = project();
  try {
    const head = ['---', 'status: draft', 'updated: 2026-12-07', 'revision: 1', '---', '', '# Intent: demo', '', '## Scope', ''];
    const tail = [
      '',
      '## Non-Goals',
      '',
      'Nothing else.',
      '',
      '### Requirement 1: A visible answer',
      '',
      '#### Acceptance Criteria',
      '',
      '1. WHEN the command runs THE TOOL SHALL print the answer (check: test/demo.test.js).',
    ];
    const filler = Array.from(
      { length: 2000 - head.length - tail.length },
      (_, index) => `- The command prints answer ${index + 1} of the run.`,
    );
    const text = [...head, ...filler, ...tail].join('\n');
    write(dir, 'specs/demo/intent.md', text);
    assert.equal(text.split('\n').length, 2000);

    const started = performance.now();
    const { code, report } = await check(dir, ['--file', 'specs/demo/intent.md']);
    const elapsed = performance.now() - started;

    assert.equal(code, 0);
    assert.equal(report.subset, 'intent');
    assert.ok(elapsed < 1000, `the subset run took ${elapsed.toFixed(1)} ms`);

    const graph = moduleGraph(fileURLToPath(new URL('../../src/commands/check.js', import.meta.url)));
    assert.ok(graph.files.length > 10, 'the walk reaches the checker modules');
    assert.deepEqual(graph.network, []);
    assert.deepEqual(graph.bare, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "the ordinary check <spec> path runs begin, stage, end, --refs and --all": async () => {
  const dir = project();
  const spec = path.join(dir, 'specs', 'demo');
  const runFile = path.join(spec, '.run.json');
  const logFile = path.join(spec, '.run.jsonl');
  try {
    write(dir, 'src/app.js', '// spec: ghost\n');

    const lines = [];
    let lockHeader = null;
    const code = await run('check', ['specs/demo', '--refs'], {
      dir,
      json: true,
      out: (text) => {
        if (lockHeader === null) {
          lockHeader = JSON.parse(readFileSync(runFile, 'utf8'));
        }
        lines.push(text);
      },
    });
    const events = lines.map((line) => JSON.parse(line));
    const report = events[events.length - 1].report;

    // begin and stage: the lock was held while the stream was written, the stage
    // pair came first and the report last.
    assert.equal(lockHeader.command, 'check');
    assert.equal(lockHeader.args.includes('--refs'), true);
    assert.equal(events[0].event, 'stage');
    assert.equal(events[0].name, 'mechanical');
    assert.equal(events[0].state, 'started');
    assert.equal(events[1].event, 'stage');
    assert.equal(events[1].state, 'finished');
    assert.equal(events.slice(0, -1).some((event) => event.event === 'report'), false);
    assert.equal(events[events.length - 1].event, 'report');

    // A specification-scoped run reports findings about that specification only; the project-level
    // reference scan stays on the project-scoped run.
    assert.equal(
      report.global.some((finding) => finding.code === 'REF_UNKNOWN_SPEC' && finding.file === 'src/app.js'),
      false,
    );

    // Without --all the draft is skipped: it stays in checked[] with no finding.
    assert.equal(report.summary.specs, 0);
    assert.deepEqual(report.checked[0].findings, []);
    assert.equal(code, 0, 'no specification finding decides the exit code');

    // end: the run event is the log's last line and the lock is gone.
    const logged = readFileSync(logFile, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    assert.deepEqual(logged[logged.length - 1], { event: 'run', state: 'finished', exitCode: 0 });
    assert.equal(existsSync(runFile), false);

    // --all validates the draft and reports its findings.
    const all = await check(dir, ['specs/demo', '--all']);
    assert.equal(all.report.summary.specs, 1);
    assert.ok(all.report.checked[0].findings.length > 0);

    // The project-scoped run keeps the global reference finding.
    const project = await check(dir, ['specs', '--refs']);
    assert.equal(
      project.report.global.some((finding) => finding.code === 'REF_UNKNOWN_SPEC' && finding.file === 'src/app.js'),
      true,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--only=brief runs the brief checker and nothing else": async () => {
  const dir = project();
  try {
    write(dir, 'specs/demo/brief.md', BRIEF);
    const { code, report } = await check(dir, ['--only=brief', 'specs/demo']);
    const codes = report.checked[0].findings.map((finding) => finding.code);

    assert.equal(report.subset, 'brief');
    assert.deepEqual(codes, ['BRIEF_NO_STATE']);
    assert.equal(code, 1, 'a critical brief finding decides the exit code');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});


const BRIEF = `---
status: in-progress
branch: work/demo
updated: 2026-12-07
---

# Brief: demo

## Behaviour

The command prints the answer.

## Acceptance

1. The command prints the answer (check: test/demo.test.js).

## Out of Scope

Nothing else.

## Verification

- node --test test/demo.test.js
`;


cases("--only=kind runs the kind checker alone (+2)", {
  "--only=kind runs the kind checker alone": async () => {
  const dir = project();
  try {
    write(dir, 'specs/demo/architecture.md', '# Architecture: demo\n');
    write(dir, 'specs/demo/contracts/core.md', '# Contract: core\n');
    write(dir, 'specs/demo/grill.md', '# Grill: demo\n');
    const { code, report } = await check(dir, ['--only=kind', 'specs/demo']);
    const codes = report.checked[0].findings.map((finding) => finding.code);

    assert.equal(report.subset, 'kind');
    assert.deepEqual(codes, ['KIND_ABSENT']);
    assert.equal(code, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--only=prose runs the prose checker alone": async () => {
  const dir = project();
  try {
    write(
      dir,
      'specs/demo/tasks.md',
      TASKS.replace('The command prints one line.', 'The command prints one line from `src/demo.js`.'),
    );
    const { code, report } = await check(dir, ['--only=prose', 'specs/demo']);
    const codes = report.checked[0].findings.map((finding) => finding.code);

    assert.equal(report.subset, 'prose');
    assert.deepEqual(codes, ['PROSE_PATH']);
    assert.equal(code, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "an unknown --only name is E_USAGE": async () => {
  const dir = project();
  try {
    await usageError(['--only=prose-and-more', 'specs/demo'], dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("--file resolves a brief to the brief artifact (+2)", {
  "--file resolves a brief to the brief artifact": async () => {
  const dir = project();
  try {
    write(dir, 'specs/demo/brief.md', BRIEF);
    const { code, report } = await check(dir, ['--file', 'specs/demo/brief.md']);
    const codes = report.checked[0].findings.map((finding) => finding.code);

    assert.equal(code, 1, 'a critical brief finding decides the exit code');
    assert.equal(report.subset, 'brief');
    assert.deepEqual(codes, ['BRIEF_NO_STATE']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--only=seams runs the seam checker alone": async () => {
  const dir = project();
  try {
    write(dir, 'specs/demo/architecture.md', [
      '# Architecture: demo',
      '',
      '## Components',
      '',
      'One command.',
      '',
      '## Seams',
      '',
      '### Seam 1: the command',
      '',
      '- **Interface.** `specs/demo`.',
      '- **Catches.** the one answer the command prints.',
      '- **Status.** confirmed',
      '',
    ].join('\n'));

    const { code, report } = await check(dir, ['--only=seams', 'specs/demo']);
    assert.equal(report.subset, 'seams');
    assert.deepEqual(report.checked[0].findings.map((finding) => finding.code), ['SEAM_INCOMPLETE']);
    assert.equal(code, 0, 'a warn does not cross the default critical threshold');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a bare positional is retried as a specification name under the root": async () => {
  const dir = project();
  try {
    const { code, report } = await check(dir, ['demo', '--only=tasks']);
    assert.equal(code, 0);
    assert.equal(report.checked.length, 1);
    assert.equal(report.checked[0].spec, 'specs/demo', 'the name resolved to the directory it matches');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

async function refused(argv, dir, code) {
  await assert.rejects(
    () => run('check', argv, { dir, json: true, out: () => {} }),
    (error) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.code, code);
      assert.equal(error.exit, 2);
      return true;
    },
  );
}



cases("a bare positional that matches no directory is E_SPEC_NOT_FOUND at exit 2 (+2)", {
  "a bare positional that matches no directory is E_SPEC_NOT_FOUND at exit 2": async () => {
  const dir = project();
  try {
    await refused(['ghost'], dir, 'E_SPEC_NOT_FOUND');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a positional with a path separator keeps the base E_NOT_FOUND": async () => {
  const dir = project();
  try {
    await refused(['ghost/demo'], dir, 'E_NOT_FOUND');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a bare positional keeps the base E_NOT_FOUND when the root is absent": async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-seams-'));
  try {
    await refused(['ghost'], dir, 'E_NOT_FOUND');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



// The retro and the rejected register, through the same command entry: the retro
// is its own subset name, the register has none and rides the amendment family's.
cases("--only=retro runs the retro checker alone (+2)", {
  "--only=retro runs the retro checker alone": async () => {
  const dir = project();
  try {
    write(dir, 'specs/demo/retro.md', [
      '# Retro: demo',
      '',
      '## Finding 1',
      '',
      '- **Kind.** mechanical',
      '- **Evidence.** `tasks.md:2` \u2014 the block named no owner.',
      '',
    ].join('\n'));

    const { code, report } = await check(dir, ['--only=retro', 'specs/demo']);
    const codes = report.checked[0].findings.map((finding) => finding.code);

    assert.equal(report.subset, 'retro');
    assert.deepEqual(codes, ['RETRO_NO_RULE_ID']);
    assert.equal(code, 1, 'a critical retro finding decides the exit code');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--file resolves a retro to the retro artifact": async () => {
  const dir = project();
  try {
    write(dir, 'specs/demo/retro.md', [
      '# Retro: demo',
      '',
      '## Finding 1',
      '',
      '- **Kind.** mechanical',
      '- **Evidence.** `tasks.md:2` \u2014 the block named no owner.',
      '',
    ].join('\n'));

    const { code, report } = await check(dir, ['--file', 'specs/demo/retro.md']);

    assert.equal(report.subset, 'retro');
    assert.deepEqual(report.checked[0].findings.map((finding) => finding.code), ['RETRO_NO_RULE_ID']);
    assert.equal(code, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--only=amendments reads the rejected register beside the amendments": async () => {
  const dir = project();
  try {
    write(dir, 'specs/demo/amendments/rejected/three-lanes.md', [
      '# Rejected: three-lanes',
      '',
      '- **Requested.** A third lane for defects.',
      '- **Refused.** 2026-12-07, by the owner.',
      '- **Reason.** A third lane needs a third rule for choosing it.',
    ].join('\n'));

    const { code, report } = await check(dir, ['--only=amendments', 'specs/demo']);
    const codes = report.checked[0].findings.map((finding) => finding.code);

    assert.equal(report.subset, 'amendments');
    assert.deepEqual(codes, ['AMENDMENT_NO_REOPEN']);
    assert.equal(code, 0, 'a warn does not cross the default critical threshold');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("a register record is attributed to no artifact name of its own (+1)", {
  "a register record is attributed to no artifact name of its own": async () => {
  const dir = project();
  try {
    write(dir, 'specs/demo/amendments/rejected/three-lanes.md', '# Rejected: three-lanes\n');
    // The attribution gives a file to a family by its parent alone, so the record is no `--file` target.
    await usageError(['--file', 'specs/demo/amendments/rejected/three-lanes.md'], dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a retro and a register record outside the root are specification artifacts": async () => {
  const dir = project();
  try {
    write(dir, 'docs/retro.md', '# Retro: demo\n');
    write(dir, 'docs/amendments/rejected/three-lanes.md', '# Rejected: three-lanes\n');

    // The finding is reported for the path the user names on purpose, never for the whole tree.
    const { report } = await check(dir, ['docs']);
    assert.deepEqual(
      report.global
        .filter((finding) => finding.code === 'SPEC_OUTSIDE_ROOT')
        .map((finding) => finding.file),
      ['docs/amendments/rejected/three-lanes.md', 'docs/retro.md'],
    );

    const plain = await check(dir, ['specs/demo']);
    assert.deepEqual(
      plain.report.global.filter((finding) => finding.code === 'SPEC_OUTSIDE_ROOT'),
      [],
      'a specification run scans no other directory of the project',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});
