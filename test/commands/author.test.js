// `author --file`: one marker file writes every artifact of the lane, preserves the frontmatter the
// tool owns and refuses a missing, unknown or empty block before writing anything.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { run as authorRun } from '../../src/commands/author.js';
import { run as newRun } from '../../src/commands/new.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const CLI = path.join(ROOT, 'bin', 'speclevel.js');

function write(dir, file, text) {
  const full = path.join(dir, ...file.split('/'));
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function read(dir, file) {
  return readFileSync(path.join(dir, ...file.split('/')), 'utf8');
}

function capture() {
  const lines = [];
  return { lines, out: (text) => lines.push(text) };
}

async function author(dir, argv) {
  const sink = capture();
  const code = await authorRun('author', argv, { dir, out: sink.out });
  return { code, stdout: sink.lines.join('') };
}

const HEAVY_BLOCKS = [
  '@@intent',
  '# Intent: demo',
  '',
  '## Scope',
  '',
  'The one behaviour.',
  '',
  '@@architecture',
  '# Architecture: demo',
  '',
  '## Components',
  '',
  'One module.',
  '',
  '@@contracts/a',
  '# Contract: a',
  '',
  '## Interface',
  '',
  'The first interface.',
  '',
  '@@contracts/b',
  '# Contract: b',
  '',
  '## Interface',
  '',
  'The second interface.',
  '',
  '@@tasks',
  '# Tasks: demo',
  '',
  '- [ ] 1. Write the module',
  '',
  '@@grill',
  '# Grill: demo',
  '',
  '### Q1. What is printed?',
  '',
  '**Answer.** One line.',
  '',
].join('\n');

const LIGHT_BLOCKS = [
  '@@brief',
  '# Brief: demo',
  '',
  'State: open',
  '',
  '@@tasks',
  '# Tasks: demo',
  '',
  '- [ ] 1. Keep the query string',
  '',
  '@@grill',
  '# Grill: demo',
  '',
].join('\n');

async function heavyProject() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-author-'));
  const sink = capture();
  assert.equal(
    await newRun('new', ['demo', '--source', 'keep the query string', '--walk'], { dir, out: sink.out }),
    0,
  );
  return dir;
}

cases("author --file writes all five heavy blocks and preserves the owned frontmatter (+2)", {
  "author --file writes all five heavy blocks and preserves the owned frontmatter": async () => {
    const dir = await heavyProject();
    try {
      const blocks = path.join(dir, 'blocks.txt');
      writeFileSync(blocks, HEAVY_BLOCKS);
      const { code, stdout } = await author(dir, ['demo', '--file', blocks]);
      assert.equal(code, 0, stdout);
      assert.ok(read(dir, 'specs/demo/intent.md').includes('The one behaviour.'));
      assert.ok(read(dir, 'specs/demo/architecture.md').includes('One module.'));
      assert.ok(read(dir, 'specs/demo/contracts/a.md').includes('The first interface.'));
      assert.ok(read(dir, 'specs/demo/contracts/b.md').includes('The second interface.'));
      assert.ok(read(dir, 'specs/demo/tasks.md').includes('- [ ] 1. Write the module'));
      assert.ok(read(dir, 'specs/demo/grill.md').includes('**Answer.** One line.'));
      const intent = read(dir, 'specs/demo/intent.md');
      assert.match(intent, /^status: draft$/m, 'status is preserved');
      assert.match(intent, /^source: keep the query string$/m, 'source is preserved');
      assert.match(intent, /^stages: walk$/m, 'stages is preserved');
      const lines = stdout.trim().split('\n');
      assert.equal(lines.length, 6, 'one line per artifact written');
      assert.ok(lines.some((line) => line.includes('specs/demo/intent.md')));
      assert.ok(lines.some((line) => line.includes('specs/demo/contracts/a.md')));
      assert.ok(lines.some((line) => line.includes('specs/demo/contracts/b.md')));
      assert.ok(lines.some((line) => line.includes('specs/demo/grill.md')));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
  "author --file writes the light lane artifacts and reads stdin with --file -": async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-author-light-'));
    try {
      const sink = capture();
      assert.equal(await newRun('new', ['demo', '--kind', 'light', '--source', 'keep it'], { dir, out: sink.out }), 0);
      const result = spawnSync(
        process.execPath,
        [CLI, '--dir', dir, 'author', 'demo', '--file', '-'],
        { cwd: dir, encoding: 'utf8', input: LIGHT_BLOCKS },
      );
      assert.equal(result.status, 0, result.stderr);
      assert.ok(read(dir, 'specs/demo/brief.md').includes('State: open'));
      assert.ok(read(dir, 'specs/demo/tasks.md').includes('Keep the query string'));
      assert.ok(existsSync(path.join(dir, 'specs', 'demo', 'grill.md')));
      assert.ok(read(dir, 'specs/demo/brief.md').includes('keep it'));
      assert.equal(result.stdout.trim().split('\n').length, 3, 'one line per light artifact');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
});

cases("a missing, unknown or empty block refuses naming the block and writes nothing (+2)", {
  "a missing block refuses and writes nothing": async () => {
    const dir = await heavyProject();
    try {
      const before = read(dir, 'specs/demo/intent.md');
      const blocks = path.join(dir, 'blocks.txt');
      writeFileSync(blocks, HEAVY_BLOCKS.replace(/@@grill[\s\S]*$/, ''));
      await assert.rejects(
        () => authorRun('author', ['demo', '--file', blocks], { dir, out: () => {} }),
        (error) => {
          assert.match(error.message, /@@grill/);
          return true;
        },
      );
      assert.equal(read(dir, 'specs/demo/intent.md'), before, 'the primary artifact is untouched');
      assert.equal(read(dir, 'specs/demo/architecture.md').includes('The one behaviour.'), false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
  "an unknown block refuses naming the block": async () => {
    const dir = await heavyProject();
    try {
      const before = read(dir, 'specs/demo/intent.md');
      const blocks = path.join(dir, 'blocks.txt');
      writeFileSync(blocks, `${HEAVY_BLOCKS}\n@@teleport\nnot a block\n`);
      await assert.rejects(
        () => authorRun('author', ['demo', '--file', blocks], { dir, out: () => {} }),
        (error) => {
          assert.match(error.message, /@@teleport/);
          return true;
        },
      );
      assert.equal(read(dir, 'specs/demo/intent.md'), before);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
  "an empty body refuses naming the block": async () => {
    const dir = await heavyProject();
    try {
      const before = read(dir, 'specs/demo/intent.md');
      const blocks = path.join(dir, 'blocks.txt');
      writeFileSync(blocks, HEAVY_BLOCKS.replace(/# Intent: demo[\s\S]*?(?=@@architecture)/, ''));
      await assert.rejects(
        () => authorRun('author', ['demo', '--file', blocks], { dir, out: () => {} }),
        (error) => {
          assert.match(error.message, /@@intent/);
          return true;
        },
      );
      assert.equal(read(dir, 'specs/demo/intent.md'), before);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
});

const LIGHT_REQUIRED_BLOCKS = [
  '@@brief',
  '# Brief: demo',
  '',
  'State: open',
  '',
  '@@tasks',
  '# Tasks: demo',
  '',
  '- [ ] 1. Keep the query string',
  '',
].join('\n');

async function lightProject() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-author-light-options-'));
  const sink = capture();
  assert.equal(await newRun('new', ['demo', '--kind', 'light', '--source', 'keep it'], { dir, out: sink.out }), 0);
  return dir;
}

cases("author keeps the tool-owned State line of a light brief (+2)", {
  "a block placeholder never overwrites the state line new wrote": async () => {
  const dir = await lightProject();
  try {
    const blocks = path.join(dir, 'blocks.txt');
    writeFileSync(
      blocks,
      LIGHT_REQUIRED_BLOCKS.replace('State: open', 'State: NEEDS CLARIFICATION'),
    );
    const { code, stdout } = await author(dir, ['demo', '--file', blocks]);
    assert.equal(code, 0, stdout);
    assert.match(read(dir, 'specs/demo/brief.md'), /^State: open$/m);
    assert.equal(read(dir, 'specs/demo/brief.md').includes('State: NEEDS CLARIFICATION'), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a block that carries no state line keeps the existing one": async () => {
  const dir = await lightProject();
  try {
    const blocks = path.join(dir, 'blocks.txt');
    writeFileSync(
      blocks,
      LIGHT_REQUIRED_BLOCKS.replace('State: open\n\n', ''),
    );
    const { code, stdout } = await author(dir, ['demo', '--file', blocks]);
    assert.equal(code, 0, stdout);
    assert.match(read(dir, 'specs/demo/brief.md'), /^State: open$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

cases("light author: @@grill is optional, but an empty one is still refused (+3)", {
  "light blocks without @@grill write two files": async () => {
    const dir = await lightProject();
    try {
      const blocks = path.join(dir, 'blocks.txt');
      writeFileSync(blocks, LIGHT_REQUIRED_BLOCKS);
      const { code, stdout } = await author(dir, ['demo', '--file', blocks]);
      assert.equal(code, 0, stdout);
      assert.ok(read(dir, 'specs/demo/brief.md').includes('State: open'));
      assert.ok(read(dir, 'specs/demo/tasks.md').includes('Keep the query string'));
      assert.equal(existsSync(path.join(dir, 'specs', 'demo', 'grill.md')), false, 'no grill.md is written');
      assert.equal(stdout.trim().split('\n').length, 2, 'exactly two artifacts written');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
  "light blocks with @@grill write three files": async () => {
    const dir = await lightProject();
    try {
      const blocks = path.join(dir, 'blocks.txt');
      writeFileSync(blocks, LIGHT_BLOCKS);
      const { code, stdout } = await author(dir, ['demo', '--file', blocks]);
      assert.equal(code, 0, stdout);
      assert.ok(read(dir, 'specs/demo/brief.md').includes('State: open'));
      assert.ok(read(dir, 'specs/demo/tasks.md').includes('Keep the query string'));
      assert.ok(existsSync(path.join(dir, 'specs', 'demo', 'grill.md')));
      assert.equal(stdout.trim().split('\n').length, 3, 'three artifacts written');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
  "light blocks with an empty @@grill refuse naming the block": async () => {
    const dir = await lightProject();
    try {
      const blocks = path.join(dir, 'blocks.txt');
      writeFileSync(blocks, `${LIGHT_REQUIRED_BLOCKS}\n@@grill\n`);
      await assert.rejects(
        () => authorRun('author', ['demo', '--file', blocks], { dir, out: () => {} }),
        (error) => {
          assert.match(error.message, /empty body for block '@@grill'/);
          return true;
        },
      );
      assert.equal(existsSync(path.join(dir, 'specs', 'demo', 'grill.md')), false, 'nothing is written on refusal');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
});
