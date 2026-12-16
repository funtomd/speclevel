// `update` reinstalls the integration for the version the binary ships and reports both versions.
//
// The verb exists instead of the advice "run `init --force`": a file this tool did not write is
// refused until `--force` names it, so a release that changed an asset never overwrites what a
// person wrote. Every test spawns the real binary in a project `init` laid out, then plays the two
// cases the contract distinguishes — a file an older release wrote, and a file the user edited.

import test, { after } from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { runCli } from '../../test-support/cli.js';
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CLI = fileURLToPath(new URL('../../bin/speclevel.js', import.meta.url));
const PACKAGE = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
const ASSET = (relativePath) => readFileSync(new URL(`../../assets/${relativePath}`, import.meta.url));
const RECORD = '.speclevel/install.json';
const SKILL = '.opencode/skills/speclevel-execute/SKILL.md';
const AGENT = '.opencode/agents/speclevel-review.md';
const GATE_COMMAND = '.opencode/commands/speclevel-review.md';

// The block's last line is about the machine, so every run in this file is given the same machine:
// a directory holding a `speclevel` executable, and an empty home directory. The detection reads the
// home directory and the execution path, so both are pinned and no host binary can be found.
const BIN = mkdtempSync(path.join(tmpdir(), 'speclevel-update-bin-'));
writeFileSync(path.join(BIN, 'speclevel'), '#!/bin/sh\n');
const HOME = mkdtempSync(path.join(tmpdir(), 'speclevel-update-home-'));
after(() => {
  rmSync(BIN, { recursive: true, force: true });
  rmSync(HOME, { recursive: true, force: true });
});

const ENV = (() => {
  const value = BIN;
  const env = { ...process.env };
  delete env.Path;
  env.PATH = value;
  env.Path = value;
  env.HOME = HOME;
  env.USERPROFILE = HOME;
  return env;
})();

function project() {
  return mkdtempSync(path.join(tmpdir(), 'speclevel-update-'));
}

function cli(dir, args) {
  return runCli([...args], { cwd: dir, env: ENV });
}

// A project `init` laid out, which is the only state `update` is asked to work in.
function installed() {
  const dir = project();
  const run = cli(dir, ['init']);
  assert.equal(run.status, 0, run.stderr);
  return dir;
}

function lines(result) {
  return result.stdout.split('\n').filter((line) => line !== '');
}

function record(dir) {
  return JSON.parse(readFileSync(path.join(dir, ...RECORD.split('/')), 'utf8'));
}

function file(dir, relative) {
  return path.join(dir, ...relative.split('/'));
}

function hash(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

// An older release's file: its text on disk and its hash in the record is exactly what that release
// left behind, so the next `update` replaces it without asking.
function writtenByAnOlderRelease(dir, relative, text) {
  writeFileSync(file(dir, relative), text);
  const current = record(dir);
  current.files[relative] = hash(text);
  writeFileSync(file(dir, RECORD), `${JSON.stringify(current, null, 2)}\n`);
}

cases("update reports the recorded version and the version the binary ships (+2)", {
  "update reports the recorded version and the version the binary ships": () => {
  const dir = installed();
  try {
    const current = record(dir);
    assert.equal(current.version, PACKAGE.version, 'the install records the version that wrote it');

    // The record is the install's memory, so a project installed by an older release carries its
    // version there and the verb reads it from that fact alone.
    current.version = '0.0.9';
    writeFileSync(file(dir, RECORD), `${JSON.stringify(current, null, 2)}\n`);

    const result = cli(dir, ['update']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(
      lines(result)[0],
      `update 0.0.9 -> ${PACKAGE.version}`,
      'the first line names the recorded version and the new one, in that order',
    );
    assert.equal(record(dir).version, PACKAGE.version, 'the record moves with the run');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a file an older release wrote is replaced, and every line is a status and a path": () => {
  const dir = installed();
  try {
    const older = '---\nname: speclevel-execute\ndescription: An older release.\n---\n\n# Older\n';
    writtenByAnOlderRelease(dir, SKILL, older);

    const result = cli(dir, ['update']);
    assert.equal(result.status, 0, result.stderr);
    const printed = lines(result);
    assert.match(printed[0], /^update \S+ -> \S+$/);
    assert.ok(printed.includes(`replaced ${SKILL}`), 'the file the record owns is replaced');
    for (const line of printed.slice(1)) {
      assert.match(line, /^(?:replaced|unchanged|created) \S+$/, `the line is ${line}`);
    }
    assert.deepEqual(readFileSync(file(dir, SKILL)), ASSET('skills/internal/speclevel-execute/SKILL.md'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a second update reports every integration file unchanged": () => {
  const dir = installed();
  try {
    const first = cli(dir, ['update']);
    assert.equal(first.status, 0, first.stderr);
    const second = cli(dir, ['update']);
    assert.equal(second.status, 0, second.stderr);
    const printed = lines(second);
    assert.match(printed[0], /^update \S+ -> \S+$/);
    assert.ok(printed.length > 1, 'the integration is reported file by file');
    for (const line of printed.slice(1)) {
      assert.match(line, /^unchanged \S+$/, `a stable install reports ${line}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("a file the user edited is refused until --force names it (+2)", {
  "a file the user edited is refused until --force names it": () => {
  const dir = installed();
  try {
    const target = file(dir, SKILL);
    appendFileSync(target, 'a paragraph of my own\n');
    const edited = readFileSync(target);

    const refused = cli(dir, ['update']);
    assert.equal(refused.status, 1, 'a modified file is a refusal');
    assert.equal(refused.stdout, '', 'a refusal writes nothing to standard output');
    assert.match(
      refused.stderr,
      /^E_FILE_MODIFIED: \.opencode\/skills\/speclevel-execute\/SKILL\.md holds content this tool did not write; rerun with --force/,
    );
    assert.deepEqual(readFileSync(target), edited, 'the refusal writes nothing');
    assert.equal(record(dir).version, PACKAGE.version, 'and not even the record is rewritten');

    const forced = cli(dir, ['update', '--force']);
    assert.equal(forced.status, 0, forced.stderr);
    assert.ok(lines(forced).includes(`replaced ${SKILL}`), 'the report names what it replaced');
    assert.deepEqual(readFileSync(target), ASSET('skills/internal/speclevel-execute/SKILL.md'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a paragraph the user added to an instruction file survives an update": () => {
  const dir = installed();
  try {
    const target = file(dir, 'AGENTS.md');
    const mine = '\n## My own rules\n\nWrite tests first.\n';
    appendFileSync(target, mine);

    const result = cli(dir, ['update']);
    assert.equal(result.status, 0, result.stderr);
    const text = readFileSync(target, 'utf8');
    assert.ok(text.includes('## My own rules'), "the user's paragraph is still there");
    assert.ok(text.includes('Write tests first.'), 'and so is its body');
    assert.equal(text.split('<!-- speclevel:entry:start -->').length - 1, 1, 'one managed block remains');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a project installed before the gate command and the subagent mode receives both": () => {
  const dir = installed();
  try {
    // The integration of the release before this change: the agent carried no mode and the gate
    // command was never written, so the record of that install names neither.
    rmSync(file(dir, GATE_COMMAND));
    const olderAgent =
      '---\nname: speclevel-review\ndescription: Rehearse one read-only pass.\n---\n\n# Reviewing\n';
    writtenByAnOlderRelease(dir, AGENT, olderAgent);
    const before = record(dir);
    delete before.files[GATE_COMMAND];
    writeFileSync(file(dir, RECORD), `${JSON.stringify(before, null, 2)}\n`);

    const result = cli(dir, ['update']);
    assert.equal(result.status, 0, result.stderr);
    const printed = lines(result);
    assert.ok(printed.includes(`created ${GATE_COMMAND}`), 'the update writes the command that was absent');
    assert.ok(printed.includes(`replaced ${AGENT}`), 'the agent the previous release wrote is replaced');
    assert.deepEqual(
      readFileSync(file(dir, GATE_COMMAND)),
      ASSET('commands/opencode/speclevel-review.md'),
      'the installed command is the asset the binary ships',
    );
    assert.match(
      readFileSync(file(dir, AGENT), 'utf8'),
      /^mode: subagent$/m,
      'the agent gains the subagent mode with no edit of its own',
    );
    assert.ok(Object.hasOwn(record(dir).files, GATE_COMMAND), 'the record now owns the command');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

// A generated verb command from a previous release whose verb is gone is no longer planned: `update`
// removes it while its bytes still hash to the record, leaves a file the user edited alone, and
// reports each removal after the planned actions.
cases("update removes a stale generated command whose content is the recorded one (+2)", {
  "update removes a stale generated command whose content is the recorded one": () => {
  const dir = installed();
  const stale = '.opencode/commands/speclevel-legacy.md';
  const other = '.opencode/commands/my-own.md';
  try {
    writtenByAnOlderRelease(dir, stale, '---\ndescription: An older verb.\n---\n\n# /speclevel-legacy\n');
    writtenByAnOlderRelease(dir, other, '---\ndescription: Mine.\n---\n');

    const result = cli(dir, ['update']);
    assert.equal(result.status, 0, result.stderr);
    const printed = lines(result);
    assert.match(printed[0], /^update \S+ -> \S+$/);
    assert.equal(printed[printed.length - 1], `removed ${stale}`, 'the removal is printed after the planned actions');
    assert.equal(existsSync(file(dir, stale)), false, 'the stale generated command is gone');
    assert.equal(existsSync(file(dir, other)), true, 'a command that is not speclevel-* is left alone');
    assert.equal(Object.hasOwn(record(dir).files, stale), false, 'the rewritten record no longer lists it');
    assert.ok(
      lines(result).includes('unchanged .opencode/commands/speclevel-status.md'),
      'current generated commands stay untouched',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a stale command with the recorded hash is reported as removed in --json": () => {
  const dir = installed();
  const stale = '.opencode/commands/speclevel-old.md';
  try {
    writtenByAnOlderRelease(dir, stale, '---\ndescription: Old.\n---\n');
    const json = cli(dir, ['update', '--json']);
    assert.equal(json.status, 0, json.stderr);
    const payload = JSON.parse(lines(json)[0]);
    assert.deepEqual(
      payload.actions[payload.actions.length - 1],
      { path: stale, status: 'removed' },
      'the removal follows the planned actions in the payload',
    );
    assert.equal(existsSync(file(dir, stale)), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

cases("a hand-edited stale command is the user's and is left alone (+1)", {
  "a hand-edited stale command is the user's and is left alone": () => {
  const dir = installed();
  const stale = '.opencode/commands/speclevel-legacy.md';
  try {
    const original = '---\ndescription: An older verb.\n---\n';
    writtenByAnOlderRelease(dir, stale, original);
    appendFileSync(file(dir, stale), 'my edit\n');

    const result = cli(dir, ['update']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(lines(result).some((line) => line.startsWith('removed ')), false, 'no removal is reported');
    assert.equal(readFileSync(file(dir, stale), 'utf8'), `${original}my edit\n`, 'the hand edit survives');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

// The instruction files are the project's: the run rewrites the block region and copies every other
// byte, so a paragraph the person added is not an edit of ours to refuse.


// The record of a project installed before this unit carries no `detected` list: it stays readable,
// and `update` fills the list from the detection it observes on its own run.
cases("a record written before the field existed gains the detection on its next update (+2)", {
  "a record written before the field existed gains the detection on its next update": () => {
  const dir = project();
  try {
    mkdirSync(path.join(dir, '.claude'), { recursive: true });
    assert.equal(cli(dir, ['init']).status, 0);
    const before = record(dir);
    assert.deepEqual(before.detected, [{ id: 'claude', sources: ['project'] }], 'init records the machine');

    delete before.detected;
    writeFileSync(file(dir, RECORD), `${JSON.stringify(before, null, 2)}\n`);
    assert.equal(record(dir).detected, undefined, 'the older record names no detection');

    const result = cli(dir, ['update']);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(
      record(dir).detected,
      [{ id: 'claude', sources: ['project'] }],
      'the update fills the list from its own detection',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a project with no install this tool wrote is E_NOT_INSTALLED, even with --force": () => {  const dir = project();
  try {
    for (const args of [['update'], ['update', '--force']]) {
      const result = cli(dir, args);
      assert.equal(result.status, 1, `${args.join(' ')} refuses`);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /^E_NOT_INSTALLED: no install this tool wrote is recorded/);
    }
    assert.equal(existsSync(file(dir, '.speclevel')), false, 'update never creates the first install');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--json prints one result object with both versions and the plan": () => {
  const dir = installed();
  try {
    const current = record(dir);
    current.version = '0.0.9';
    writeFileSync(file(dir, RECORD), `${JSON.stringify(current, null, 2)}\n`);

    const json = cli(dir, ['update', '--json']);
    assert.equal(json.status, 0, json.stderr);
    const printed = lines(json);
    assert.equal(printed.length, 1, 'the payload is the only line');
    const payload = JSON.parse(printed[0]);
    assert.equal(payload.event, 'result');
    assert.equal(payload.command, 'update');
    assert.equal(payload.from, '0.0.9');
    assert.equal(payload.to, PACKAGE.version);
    assert.ok(payload.actions.length >= 6, 'the plan names the integration files');
    for (const action of payload.actions) {
      assert.equal(typeof action.path, 'string');
      assert.ok(['created', 'replaced', 'unchanged'].includes(action.status));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



const PROFILE = '.speclevel/profiles/expanded.json';
const DEFAULT_LANE = '.speclevel/profiles/default.json';

// The expanded profile of the release before `exec` existed: the same asset without the new verb.
function previousExpanded() {
  return readFileSync(new URL('../../assets/profiles/expanded.json', import.meta.url), 'utf8')
    .replace(/,\n    "exec"/, '');
}

// The expanded profile exactly as released in v0.4.0: no `flow` and no `exec`. A project from that
// release carries no data baselines in its install record.
function legacyExpanded() {
  return readFileSync(new URL('../../assets/profiles/expanded.json', import.meta.url), 'utf8')
    .replace(/,\n    "finalize"/, '')
    .replace(/,\n    "flow",\n    "exec"/, '');
}

cases("update refreshes unmodified data files and makes exec visible (+5)", {
  "an unmodified old profile is replaced and exec is no longer hidden": () => {
    const dir = installed();
    try {
      const old = previousExpanded();
      writeFileSync(file(dir, PROFILE), old);
      const before = record(dir);
      before.data[PROFILE] = hash(old);
      writeFileSync(file(dir, RECORD), `${JSON.stringify(before, null, 2)}\n`);

      const hidden = cli(dir, ['exec', 'status', 'demo']);
      assert.equal(hidden.status, 2, 'the old profile hides exec');
      assert.match(hidden.stderr, /^E_VERB_HIDDEN: /);

      const result = cli(dir, ['update']);
      assert.equal(result.status, 0, result.stderr);
      assert.ok(lines(result).includes(`replaced ${PROFILE}`));
      assert.ok(readFileSync(file(dir, PROFILE), 'utf8').includes('"exec"'));
      assert.equal(record(dir).data[PROFILE], hash(ASSET('profiles/expanded.json').toString('utf8')));

      const zero = { runner: 'command', command: ['node', '-e', '0'] };
      writeFileSync(
        file(dir, '.speclevel/orchestration.json'),
        `${JSON.stringify({
          version: 1,
          isolation: 'workspace',
          concurrency: 1,
          shared: { parallelWrite: false },
          roles: {
            author: { ...zero, readOnly: false },
            reviewer: { ...zero, readOnly: true },
            worker: { ...zero, readOnly: false },
          },
          humanGate: { required: 'required' },
          flow: { maxAttempts: 2, warnings: 'record' },
        }, null, 2)}\n`,
      );
      mkdirSync(file(dir, 'specs/demo'), { recursive: true });
      const visible = cli(dir, ['exec', 'status', 'demo']);
      assert.equal(visible.status, 0, visible.stderr);
      assert.equal(visible.stderr.includes('E_VERB_HIDDEN'), false);
      assert.equal(visible.stdout, 'no exec run for demo\n');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
  "a legacy v0.4.0 profile with no recorded baseline is refreshed": () => {
    const dir = installed();
    try {
      writeFileSync(file(dir, PROFILE), legacyExpanded());
      const before = record(dir);
      delete before.data;
      writeFileSync(file(dir, RECORD), `${JSON.stringify(before, null, 2)}\n`);

      const result = cli(dir, ['update']);
      assert.equal(result.status, 0, result.stderr);
      assert.ok(lines(result).includes(`replaced ${PROFILE}`));
      assert.deepEqual(readFileSync(file(dir, PROFILE)), ASSET('profiles/expanded.json'));
      assert.ok(record(dir).data[PROFILE]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
  "a modified profile is refused without --force and preserved byte for byte": () => {
    const dir = installed();
    try {
      appendFileSync(file(dir, PROFILE), '\n');
      const edited = readFileSync(file(dir, PROFILE));
      const before = readFileSync(file(dir, RECORD));

      const refused = cli(dir, ['update']);
      assert.equal(refused.status, 1);
      assert.match(refused.stderr, /^E_FILE_MODIFIED: \.speclevel\/profiles\/expanded\.json holds content/);
      assert.deepEqual(readFileSync(file(dir, PROFILE)), edited);
      assert.deepEqual(readFileSync(file(dir, RECORD)), before);

      const forced = cli(dir, ['update', '--force']);
      assert.equal(forced.status, 0, forced.stderr);
      assert.ok(lines(forced).includes(`replaced ${PROFILE}`));
      assert.deepEqual(readFileSync(file(dir, PROFILE)), ASSET('profiles/expanded.json'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
  "a missing data file is created": () => {
    const dir = installed();
    try {
      rmSync(file(dir, DEFAULT_LANE));

      const result = cli(dir, ['update']);
      assert.equal(result.status, 0, result.stderr);
      assert.ok(lines(result).includes(`created ${DEFAULT_LANE}`));
      assert.deepEqual(readFileSync(file(dir, DEFAULT_LANE)), ASSET('profiles/default.json'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
  "a second update leaves refreshed data files unchanged": () => {
    const dir = installed();
    try {
      writeFileSync(file(dir, PROFILE), previousExpanded());
      const before = record(dir);
      before.data[PROFILE] = hash(previousExpanded());
      writeFileSync(file(dir, RECORD), `${JSON.stringify(before, null, 2)}\n`);
      assert.equal(cli(dir, ['update']).status, 0);
      const second = cli(dir, ['update']);
      assert.equal(second.status, 0, second.stderr);
      for (const line of lines(second).slice(1)) {
        assert.match(line, /^unchanged \S+$/, `the line is ${line}`);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
});

test('a malformed record is E_IO rather than a silent reinstall', () => {
  const dir = installed();
  try {
    writeFileSync(file(dir, RECORD), '{ not json');
    const result = cli(dir, ['update']);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /^E_IO: \.speclevel\/install\.json is not valid JSON/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
