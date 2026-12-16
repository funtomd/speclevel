// Proofs for `new` (Requirements 3.1-3.3, 3.5, 8.3): the scaffold of both lanes, the refusals, the
// lane flag and the template rules.
//
// Every case spawns the real binary against a fresh temporary project, so the proof covers the
// command boundary as well as the command module.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { runCli } from '../../test-support/cli.js';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CLI = path.join(ROOT, 'bin', 'speclevel.js');

// The four artifacts a scaffold must produce, in the order the command writes them. The contracts
// directory is created empty and writes no example contract.
const ARTIFACTS = Object.freeze([
  'intent.md',
  'architecture.md',
  'tasks.md',
  'grill.md',
]);

function project() {
  return mkdtempSync(path.join(tmpdir(), 'speclevel-new-'));
}

function cli(cwd, args) {
  return runCli(['new', ...args, '--dir', cwd], { cwd });
}

function read(dir, relative) {
  return readFileSync(path.join(dir, relative), 'utf8');
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

// A scaffolding case owns a temporary project for the duration of one test and always removes it.
function inProject(body) {
  const dir = project();
  try {
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

cases("new creates the four artifacts, an empty contracts directory and the slug and date substituted (+2)", {
  "new creates the four artifacts, an empty contracts directory and the slug and date substituted": () => {
  inProject((dir) => {
    const result = cli(dir, ['store-admin']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');

    for (const relative of ARTIFACTS) {
      const file = path.join(dir, 'specs', 'store-admin', relative);
      assert.ok(existsSync(file), `${relative} was not created`);
      assert.doesNotMatch(readFileSync(file, 'utf8'), /\{\{(name|date)\}\}/, `${relative} kept a known token`);
    }
    const contracts = path.join(dir, 'specs', 'store-admin', 'contracts');
    assert.ok(existsSync(contracts), 'the contracts directory is created');
    assert.deepEqual(readdirSync(contracts), [], 'the contracts directory is empty');

    const intent = read(dir, 'specs/store-admin/intent.md');
    assert.match(intent, /^# Intent: store-admin$/m);
    assert.match(intent, new RegExp(`^updated: ${today()}$`, 'm'));
    assert.match(read(dir, 'specs/store-admin/tasks.md'), /^# Tasks: store-admin$/m);
    assert.match(read(dir, 'specs/store-admin/architecture.md'), /^# Architecture: store-admin$/m);
    assert.match(read(dir, 'specs/store-admin/grill.md'), /^# Grill: store-admin$/m);

    const lines = result.stdout.trimEnd().split('\n');
    const actions = lines.slice(0, ARTIFACTS.length + 1);
    assert.deepEqual(
      actions,
      [...ARTIFACTS, 'blocks.txt'].map((relative) => `created specs/store-admin/${relative}`),
      result.stdout,
    );
    assert.equal(lines[actions.length], 'next:', result.stdout);
    assert.ok(
      lines.some((line) => line.trim() === 'speclevel author store-admin --file specs/store-admin/blocks.txt'),
      result.stdout,
    );
    assert.ok(lines.some((line) => line.trim() === 'speclevel check specs/store-admin --all'), result.stdout);
    assert.ok(
      lines.some((line) => line.trim()
        === 'speclevel finalize store-admin --agreed-by speclevel-review --reviewer speclevel-review --notes "autonomous clean round"'),
      result.stdout,
    );
    assert.ok(lines.some((line) => line.includes('after status approved: STOP; never run author/check/finalize/stage again')));
    const blocks = read(dir, 'specs/store-admin/blocks.txt');
    assert.ok(Buffer.byteLength(blocks) <= 4 * 1024, `heavy blocks.txt is ${Buffer.byteLength(blocks)} bytes`);
    assert.ok(blocks.includes('@@intent') && blocks.includes('@@architecture'));
    assert.ok(blocks.includes('@@contracts/core') && blocks.includes('@@tasks') && blocks.includes('@@grill'));
    assert.ok(blocks.includes('TODO'));
  });
},
  "a fresh spec is clean apart from the placeholders the author must fill": () => {
  inProject((dir) => {
    // `init` writes the project register; copy the shipped one so the Constitution Check is demanded.
    writeFileSync(
      path.join(dir, 'principles.md'),
      readFileSync(path.join(ROOT, 'assets', 'templates', 'principles.md')),
    );
    assert.equal(cli(dir, ['store-admin']).status, 0);

    const checked = spawnSync(
      process.execPath,
      [CLI, 'check', 'specs/store-admin', '--all', '--json', '--dir', dir],
      { cwd: dir, encoding: 'utf8' },
    );
    const events = checked.stdout
      .trim()
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => JSON.parse(line));
    const report = events[events.length - 1].report;
    const codes = [
      ...new Set([
        ...report.checked.flatMap((entry) => entry.findings.map((finding) => finding.code)),
        ...report.global.map((finding) => finding.code),
      ]),
    ].sort();

    assert.deepEqual(
      codes,
      [
        'CLARIFY_OPEN',
        'GRILL_TOO_FEW',
        'GRILL_UNANSWERED',
        'INTENT_CHECK_UNNAMED',
        'INTENT_PLACEHOLDER',
        'SOURCE_MISSING',
        'TASK_STATUS',
      ],
      'only the template placeholders the author must fill remain, and the shipped Constitution and Change lines pass',
    );
  });
},
  "new writes an empty source field, and --source fills it in the same call": () => {
  inProject((dir) => {
    const request = 'When the filter matches nothing, the list shows "No tasks for <filter>".';
    assert.equal(cli(dir, ['heavy-admin']).status, 0);
    assert.match(read(dir, 'specs/heavy-admin/intent.md'), /^source:$/m, 'the heavy artifact carries the field');

    const light = cli(dir, ['light-admin', '--kind', 'light']);
    assert.equal(light.status, 0, light.stderr);
    assert.match(read(dir, 'specs/light-admin/brief.md'), /^source:$/m, 'the light primary carries the field');
    assert.equal(
      existsSync(path.join(dir, 'specs', 'light-admin', 'intent.md')),
      false,
      'the light lane writes no intent',
    );

    const filledBrief = cli(dir, ['brief-filled', '--kind', 'light', '--source', request]);
    assert.equal(filledBrief.status, 0, filledBrief.stderr);
    // The value is written after every token is substituted, so the request reaches the artifact as typed.
    assert.ok(
      read(dir, 'specs/brief-filled/brief.md').includes(`\nsource: ${request}\n`),
      'the light brief carries the request on its own frontmatter line',
    );

    const filledSuite = cli(dir, ['suite-filled', '--source', request]);
    assert.equal(filledSuite.status, 0, filledSuite.stderr);
    assert.ok(
      read(dir, 'specs/suite-filled/intent.md').includes(`\nsource: ${request}\n`),
      'the heavy intent carries the request on its own frontmatter line',
    );

    // A project copy written before the field existed gains the line under its opening fence.
    mkdirSync(path.join(dir, 'specs', '_template'), { recursive: true });
    writeFileSync(
      path.join(dir, 'specs', '_template', 'intent.md'),
      '---\nkind: heavy\n---\n\n# Intent: {{name}}\n',
    );
    const legacy = cli(dir, ['legacy-copy', '--source', request]);
    assert.equal(legacy.status, 0, legacy.stderr);
    assert.match(
      read(dir, 'specs/legacy-copy/intent.md'),
      new RegExp(`^---\\nsource: ${request.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\nkind: heavy\\n`, 'm'),
    );
  });
},
});



cases("--source is refused when it is empty or would break the frontmatter line (+2)", {
  "--source is refused when it is empty or would break the frontmatter line": () => {
  inProject((dir) => {
    for (const value of ['', '   ', 'one line\nanother']) {
      const result = cli(dir, ['broken', '--source', value]);
      assert.equal(result.status, 2, `${JSON.stringify(value)} exited ${result.status}`);
      assert.match(result.stderr, /^E_USAGE: --source must carry the request/);
    }
    assert.equal(existsSync(path.join(dir, 'specs')), false, 'a refused value wrote the specs root');
  });
},
  "a second run without --force is E_SPEC_EXISTS and changes nothing": () => {
  inProject((dir) => {
    assert.equal(cli(dir, ['store-admin']).status, 0);
    const before = read(dir, 'specs/store-admin/intent.md');

    const second = cli(dir, ['store-admin']);
    assert.equal(second.status, 1);
    assert.equal(second.stdout, '');
    assert.match(second.stderr, /^E_SPEC_EXISTS: /);
    assert.equal(read(dir, 'specs/store-admin/intent.md'), before);
  });
},
  "--force rewrites every artifact of an existing specification": () => {
  inProject((dir) => {
    assert.equal(cli(dir, ['store-admin']).status, 0);
    writeFileSync(path.join(dir, 'specs', 'store-admin', 'intent.md'), 'local edit\n');

    const forced = cli(dir, ['store-admin', '--force']);
    assert.equal(forced.status, 0, forced.stderr);
    const intent = read(dir, 'specs/store-admin/intent.md');
    assert.match(intent, /^# Intent: store-admin$/m);
    assert.doesNotMatch(intent, /local edit/);
    assert.match(forced.stdout, /^replaced specs\/store-admin\/intent\.md$/m);
  });
},
});

cases("--source-file and --source - carry a quoted JSON request on one line (+2)", {
  "--source-file and --source - carry a quoted JSON request on one line": () => {
  inProject((dir) => {
    const request = '{"items": ["a", "b"], "note": "say (hi), then stop"}';
    writeFileSync(path.join(dir, 'request.json'), `${request}\n`);

    const heavy = cli(dir, ['json-file', '--source-file', 'request.json']);
    assert.equal(heavy.status, 0, heavy.stderr);
    assert.ok(
      read(dir, 'specs/json-file/intent.md').includes(`\nsource: ${request}\n`),
      'the file request lands verbatim on the source line',
    );

    const stdin = spawnSync(
      process.execPath,
      [CLI, 'new', 'json-stdin', '--kind', 'light', '--source', '-', '--dir', dir],
      { cwd: dir, encoding: 'utf8', input: `${request}\n\n` },
    );
    assert.equal(stdin.status, 0, stdin.stderr);
    assert.ok(
      read(dir, 'specs/json-stdin/brief.md').includes(`\nsource: ${request}\n`),
      'the stdin request lands verbatim on the source line',
    );
  });
},
  "--source and --source-file are refused when combined or when the value spans lines": () => {
  inProject((dir) => {
    writeFileSync(path.join(dir, 'request.json'), 'one line\n');
    const both = cli(dir, ['both', '--source', 'plain', '--source-file', 'request.json']);
    assert.equal(both.status, 2, both.stderr);
    assert.match(both.stderr, /^E_USAGE: --source and --source-file cannot be combined$/m);
    assert.equal(existsSync(path.join(dir, 'specs', 'both')), false, 'a refused pair wrote nothing');

    writeFileSync(path.join(dir, 'multi.txt'), 'one line\nanother line\n');
    const multiFile = cli(dir, ['multi-file', '--source-file', 'multi.txt']);
    assert.equal(multiFile.status, 2, multiFile.stderr);
    assert.match(multiFile.stderr, /^E_USAGE: --source-file "multi\.txt" must carry the request on one line, non-empty$/m);

    const multiStdin = spawnSync(
      process.execPath,
      [CLI, 'new', 'multi-stdin', '--source', '-', '--dir', dir],
      { cwd: dir, encoding: 'utf8', input: 'one line\nanother line\n' },
    );
    assert.equal(multiStdin.status, 2, multiStdin.stderr);
    assert.match(multiStdin.stderr, /^E_USAGE: --source - must carry the request on one line, non-empty$/m);
    assert.equal(existsSync(path.join(dir, 'specs', 'multi-file')), false, 'a refused value wrote nothing');
    assert.equal(existsSync(path.join(dir, 'specs', 'multi-stdin')), false, 'a refused stdin value wrote nothing');

    const missing = cli(dir, ['missing-file', '--source-file', 'absent.json']);
    assert.equal(missing.status, 2, missing.stderr);
    assert.match(missing.stderr, /^E_NOT_FOUND: --source-file "absent\.json" does not exist$/m);
  });
},
});

cases("--source-file strips a leading byte-order mark from the request (+1)", {
  "--source-file strips a leading byte-order mark from the request": () => {
  inProject((dir) => {
    const request = '"items": ["a"]';
    writeFileSync(path.join(dir, 'bom-request.json'), `\uFEFF${request}\n`, 'utf8');

    const result = cli(dir, ['bom-file', '--source-file', 'bom-request.json']);
    assert.equal(result.status, 0, result.stderr);
    const intent = read(dir, 'specs/bom-file/intent.md');
    assert.ok(intent.includes(`\nsource: ${request}\n`), 'the BOM never reaches the source line');
    assert.equal(intent.startsWith('\uFEFF'), false, 'no BOM at the head of the artifact');
  });
},
});

cases("an invalid name is E_BAD_NAME, exits 2 and builds no path (+2)", {
  "an invalid name is E_BAD_NAME, exits 2 and builds no path": () => {
  inProject((dir) => {
    for (const name of ['../escape', 'Bad_Name', '']) {
      const result = cli(dir, [name]);
      assert.equal(result.status, 2, `${JSON.stringify(name)} exited ${result.status}`);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /^E_BAD_NAME: /);
    }
    assert.equal(existsSync(path.join(dir, 'specs')), false, 'a refused name wrote the specs root');
    assert.equal(existsSync(path.resolve(dir, '..', 'escape')), false, 'a refused name escaped the project');
  });
},
  "a project template wins file by file and an unknown token survives unchanged": () => {
  inProject((dir) => {
    mkdirSync(path.join(dir, 'specs', '_template'), { recursive: true });
    writeFileSync(path.join(dir, 'specs', '_template', 'grill.md'), '# Grill: {{name}}\n\n{{other}}\n');

    const result = cli(dir, ['store-admin']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(read(dir, 'specs/store-admin/grill.md'), '# Grill: store-admin\n\n{{other}}\n');
    // The other four artifacts still come from the bundled set.
    assert.match(read(dir, 'specs/store-admin/intent.md'), /^# Intent: store-admin$/m);
    assert.match(read(dir, 'specs/store-admin/tasks.md'), /^# Tasks: store-admin$/m);
  });
},
  "a project copy written by init --templates wins over the package, and its absence falls back": () => {
  inProject((dir) => {
    // A project that never opted in is scaffolded from the package.
    const shipped = cli(dir, ['first-admin']);
    assert.equal(shipped.status, 0, shipped.stderr);
    assert.match(read(dir, 'specs/first-admin/intent.md'), /^# Intent: first-admin$/m);

    const initialised = runCli(['--dir', dir, 'init', '--templates'], { cwd: dir });
    assert.equal(initialised.status, 0, initialised.stderr);
    assert.ok(existsSync(path.join(dir, 'specs', '_template', 'intent.md')), 'the opt-in wrote the copy');

    writeFileSync(path.join(dir, 'specs', '_template', 'intent.md'), '# Intent: {{name}}\n\nproject copy\n');
    const copied = cli(dir, ['second-admin']);
    assert.equal(copied.status, 0, copied.stderr);
    assert.equal(read(dir, 'specs/second-admin/intent.md'), '# Intent: second-admin\n\nproject copy\n');
  });
},
});



cases("--json returns one result object with an action per created file (+2)", {
  "--json returns one result object with an action per created file": () => {
  inProject((dir) => {
    const result = cli(dir, ['store-admin', '--json']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trimEnd().split('\n').length, 1, 'the result is one line');

    const payload = JSON.parse(result.stdout);
    assert.equal(payload.event, 'result');
    assert.equal(payload.command, 'new');
    assert.equal(payload.actions.length, ARTIFACTS.length + 1);
    assert.deepEqual(
      payload.actions.map((action) => action.status),
      [...ARTIFACTS, 'blocks.txt'].map(() => 'created'),
    );
    assert.equal(payload.actions[0].path, 'specs/store-admin/intent.md');
    assert.equal(payload.actions.at(-1).path, 'specs/store-admin/blocks.txt');
    for (const action of payload.actions) {
      assert.ok(existsSync(path.join(dir, action.path)), `${action.path} is reported but absent`);
    }
    assert.ok(payload.next.includes('speclevel author store-admin --file specs/store-admin/blocks.txt'));
    assert.ok(payload.next.includes('speclevel check specs/store-admin --all'));
  });
},
  "--kind light writes the brief and its plan, and no other artifact": () => {
  inProject((dir) => {
    const result = cli(dir, ['store-admin', '--kind', 'light']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    const outLines = result.stdout.trimEnd().split('\n');
    assert.deepEqual(outLines.slice(0, 3), [
      'created specs/store-admin/brief.md',
      'created specs/store-admin/tasks.md',
      'created specs/store-admin/blocks.txt',
    ]);
    assert.equal(outLines[3], 'next:');
    assert.ok(outLines.some((line) => line.trim() === 'speclevel author store-admin --file specs/store-admin/blocks.txt'));
    assert.ok(outLines.some((line) => line.trim() === 'speclevel check specs/store-admin --all'));
    const lightBlocks = read(dir, 'specs/store-admin/blocks.txt');
    assert.ok(Buffer.byteLength(lightBlocks) <= 2.5 * 1024, `light blocks.txt is ${Buffer.byteLength(lightBlocks)} bytes`);
    assert.ok(lightBlocks.includes('TODO'));
    assert.ok(lightBlocks.includes('@@brief') && lightBlocks.includes('@@tasks'));
    assert.equal(lightBlocks.includes('@@intent'), false, 'the light block scaffold carries no heavy block');

    const brief = read(dir, 'specs/store-admin/brief.md');
    assert.match(brief, /^# Brief: TODO$/m);
    assert.match(brief, /^kind: light$/m);
    assert.match(brief, /^State: open$/m, 'the light scaffold writes the tool-owned state line open');
    assert.match(brief, new RegExp(`^updated: ${today()}$`, 'm'));
    assert.doesNotMatch(brief, /\{\{(name|date)\}\}/);

    const plan = read(dir, 'specs/store-admin/tasks.md');
    assert.match(plan, /^# Tasks: store-admin$/m);
    assert.match(plan, /^- \[ \] 1\. /m, 'the plan carries a task block');
    assert.match(plan, /## Task Dependency Graph/, 'the plan carries its graph');
    const constitution = plan.slice(plan.indexOf('## Constitution Check'));
    const answers = constitution.split(/\r?\n/).filter((line) => /^- \d+\./.test(line));
    assert.deepEqual(
      answers,
      [
        '- 1. pass: TODO evidence or N/A with reason',
        '- 3. pass: TODO evidence or N/A with reason',
        '- 4. pass: TODO evidence or N/A with reason',
      ],
      'the light scaffold pre-answers its three light rules with evidence placeholders and no heavy-only one',
    );

    for (const relative of ARTIFACTS.filter((file) => file !== 'tasks.md')) {
      assert.equal(
        existsSync(path.join(dir, 'specs', 'store-admin', relative)),
        false,
        `the light lane wrote ${relative}`,
      );
    }
    assert.equal(existsSync(path.join(dir, 'specs', 'store-admin', 'contracts')), false);

    const machine = JSON.parse(cli(dir, ['other-admin', '--kind=light', '--json']).stdout);
    assert.deepEqual(machine.actions, [
      { path: 'specs/other-admin/brief.md', status: 'created' },
      { path: 'specs/other-admin/tasks.md', status: 'created' },
      { path: 'specs/other-admin/blocks.txt', status: 'created' },
    ]);
  });
},
  "--kind heavy and a bare run both write the four artifacts and leave contracts empty": () => {
  inProject((dir) => {
    for (const [slug, flags] of [['first-admin', ['--kind', 'heavy']], ['second-admin', []]]) {
      const result = cli(dir, [slug, ...flags]);
      assert.equal(result.status, 0, result.stderr);
      for (const relative of ARTIFACTS) {
        assert.ok(existsSync(path.join(dir, 'specs', slug, relative)), `${slug}/${relative} is missing`);
      }
      assert.match(read(dir, `specs/${slug}/intent.md`), /^kind: heavy$/m);
      assert.equal(existsSync(path.join(dir, 'specs', slug, 'brief.md')), false, `${slug} wrote a brief`);
      const tasks = read(dir, `specs/${slug}/tasks.md`);
      const answers = tasks.split(/\r?\n/).filter((line) => /^- \d+\. pass: .+/.test(line));
      assert.equal(answers.length, 6, 'the heavy scaffold keeps its six rule lines answered with evidence placeholders');
    }
  });
},
});

// The lane flag: the light skeleton is one brief, the heavy skeleton is the five artifacts, and the
// lane field of the heavy scaffold is written by the intent template itself.



cases("an unknown --kind is E_USAGE, exits 2 and builds no path (+2)", {
  "an unknown --kind is E_USAGE, exits 2 and builds no path": () => {
  inProject((dir) => {
    for (const flags of [['--kind', 'huge'], ['--kind=huge']]) {
      const result = cli(dir, ['store-admin', ...flags]);
      assert.equal(result.status, 2, `${flags.join(' ')} exited ${result.status}`);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /^E_USAGE: /);
    }
    assert.equal(existsSync(path.join(dir, 'specs')), false, 'a refused kind wrote the specs root');
  });
},
  "the light form keeps the slug rule and the occupied-target refusal": () => {
  inProject((dir) => {
    const refused = cli(dir, ['../escape', '--kind', 'light']);
    assert.equal(refused.status, 2);
    assert.match(refused.stderr, /^E_BAD_NAME: /);
    assert.equal(existsSync(path.resolve(dir, '..', 'escape')), false, 'a refused name escaped the project');

    assert.equal(cli(dir, ['store-admin', '--kind', 'light']).status, 0);
    const second = cli(dir, ['store-admin', '--kind', 'light']);
    assert.equal(second.status, 1);
    assert.equal(second.stdout, '');
    assert.match(second.stderr, /^E_SPEC_EXISTS: /);
    assert.match(read(dir, 'specs/store-admin/brief.md'), /^# Brief: TODO$/m);
  });
},
  "a project brief template wins over the bundled one": () => {
  inProject((dir) => {
    mkdirSync(path.join(dir, 'specs', '_template'), { recursive: true });
    writeFileSync(path.join(dir, 'specs', '_template', 'brief.md'), '# Brief: {{name}}\n\n{{other}}\n');

    const result = cli(dir, ['store-admin', '--kind', 'light']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(read(dir, 'specs/store-admin/brief.md'), '# Brief: store-admin\n\n{{other}}\n');
  });
},
  "--kind bug writes the light-lane bug brief with Diagnosis and a minimal bug scaffold": () => {
  inProject((dir) => {
    writeFileSync(path.join(dir, 'request.txt'), 'Fix the redirect losing its query string.\n');
    const result = cli(dir, ['bugfix-admin', '--kind', 'bug', '--source-file', 'request.txt']);
    assert.equal(result.status, 0, result.stderr);
    const brief = read(dir, 'specs/bugfix-admin/brief.md');
    assert.match(brief, /^kind: light$/m);
    assert.match(brief, /^type: bug$/m);
    assert.match(brief, /^source: Fix the redirect losing its query string\.$/m);
    assert.match(brief, /^## Diagnosis$/m);
    assert.match(brief, /^- Command: /m);
    assert.match(brief, /^- Exit: /m);
    assert.match(brief, /^- Observed: /m);
    assert.ok(existsSync(path.join(dir, 'specs', 'bugfix-admin', 'tasks.md')));
    assert.equal(existsSync(path.join(dir, 'specs', 'bugfix-admin', 'intent.md')), false);
    const blocks = read(dir, 'specs/bugfix-admin/blocks.txt');
    assert.ok(Buffer.byteLength(blocks) <= 2.5 * 1024, `bug blocks.txt is ${Buffer.byteLength(blocks)} bytes`);
    assert.ok(blocks.includes('@@brief') && blocks.includes('@@tasks'));
    assert.ok(blocks.includes('bug'));
    assert.ok(blocks.includes('Diagnosis'));
    assert.ok(result.stdout.includes('speclevel finalize bugfix-admin --agreed-by speclevel-review --reviewer speclevel-review --notes "autonomous clean round"'));
    assert.ok(result.stdout.includes('after status approved: STOP'));
  });
},
});
