// `check --stage <name>` records the stage at `agent` in the same call when it reports no critical
// and writes nothing when it reports one; the human gate still requires `--note`.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { run as checkRun } from '../../src/commands/check.js';
import { run as stageRun } from '../../src/commands/stage.js';

const CLEAN = fileURLToPath(new URL('../fixtures/clean', import.meta.url));

function project() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-check-stage-'));
  cpSync(CLEAN, dir, { recursive: true });
  const intentPath = path.join(dir, 'specs', 'demo', 'intent.md');
  let text = readFileSync(intentPath, 'utf8');
  text = text.replace(/^---\n[\s\S]*?\n---/, [
    '---',
    'kind: heavy',
    'status: draft',
    'updated: 2026-12-14',
    'revision: 1',
    'stage-intent: human',
    '---',
  ].join('\n'));
  writeFileSync(intentPath, text);
  return dir;
}

function capture() {
  const lines = [];
  return { lines, out: (text) => lines.push(text) };
}

function read(dir, file) {
  return readFileSync(path.join(dir, ...file.split('/')), 'utf8');
}

cases("check --stage records the stage at agent when clean and writes nothing on a critical (+2)", {
  "check --stage requirements with no critical records the stage at agent and prints it": async () => {
    const dir = project();
    try {
      const sink = capture();
      const code = await checkRun('check', ['--stage', 'requirements', 'specs/demo'], { dir, out: sink.out });
      assert.equal(code, 0, sink.lines.join(''));
      assert.match(sink.lines.join(''), /^stage requirements: agent$/m);
      assert.match(read(dir, 'specs/demo/intent.md'), /^stage-requirements: agent$/m);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
  "check --stage requirements with a critical records nothing": async () => {
    const dir = project();
    try {
      const intentPath = path.join(dir, 'specs', 'demo', 'intent.md');
      writeFileSync(intentPath, `${readFileSync(intentPath, 'utf8')}\nNEEDS CLARIFICATION: name the caller.\n`);
      const sink = capture();
      const code = await checkRun('check', ['--stage', 'requirements', 'specs/demo'], { dir, out: sink.out });
      assert.equal(code, 1, sink.lines.join(''));
      assert.equal(sink.lines.join('').includes('stage requirements:'), false);
      assert.equal(read(dir, 'specs/demo/intent.md').includes('stage-requirements:'), false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
  "the human gate at requirements still needs --note": async () => {
    const dir = project();
    try {
      const intentPath = path.join(dir, 'specs', 'demo', 'intent.md');
      writeFileSync(
        intentPath,
        readFileSync(intentPath, 'utf8').replace(/^---\n[\s\S]*?\n---/, [
          '---',
          'kind: heavy',
          'status: draft',
          'updated: 2026-12-14',
          'revision: 1',
          'stage-intent: human',
          'stage-requirements: agent',
          '---',
        ].join('\n')),
      );
      await assert.rejects(
        () => stageRun('stage', ['demo', 'requirements', '--human'], { dir, out: () => {} }),
        (error) => {
          assert.equal(error.code, 'E_STAGE_NOTE');
          return true;
        },
      );
      assert.match(read(dir, 'specs/demo/intent.md'), /^stage-requirements: agent$/m);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
});
