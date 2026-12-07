// Run-state proofs: the lock, the stage pair and the --watch tail (Requirement 25).

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import path from 'node:path';

import { CliError } from '../../src/exit.js';
import {
  LOG_FILE,
  RUN_FILE,
  appendEvent,
  begin,
  end,
  isLocked,
  readEvents,
  stage,
  watch,
} from '../../src/runstate.js';

function tempDir() {
  return mkdtempSync(path.join(tmpdir(), 'speclevel-runstate-'));
}

function lockPath(dir) {
  return path.join(dir, RUN_FILE);
}

function rawLock(dir) {
  return JSON.parse(readFileSync(lockPath(dir), 'utf8'));
}

test('begin writes the four-field header and end removes the lock', () => {
  const dir = tempDir();
  try {
    const before = Date.now();
    const run = begin(dir, { command: 'check', args: ['specs/one'] });
    const header = rawLock(dir);

    assert.deepEqual(Object.keys(header), ['command', 'startedAt', 'pid', 'args']);
    assert.equal(header.command, 'check');
    assert.equal(header.pid, process.pid);
    assert.deepEqual(header.args, ['specs/one']);
    assert.match(header.startedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    assert.ok(Date.parse(header.startedAt) >= before - 1000);

    // The returned object is the header; the directory rides along unseen.
    assert.deepEqual(run, header);
    assert.deepEqual(Object.keys(run), ['command', 'startedAt', 'pid', 'args']);
    assert.equal(run.specDir, dir);

    end(dir);
    assert.equal(existsSync(lockPath(dir)), false);
    end(dir); // absent is not an error
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a live lock refuses the second begin without touching the held run', () => {
  const dir = tempDir();
  try {
    const held = begin(dir, { command: 'check' });
    appendEvent(dir, { event: 'stage', name: 'mechanical', state: 'started' });

    assert.throws(
      () => begin(dir, { command: 'check' }),
      (error) => {
        assert.ok(error instanceof CliError);
        assert.equal(error.code, 'E_RUN_ACTIVE');
        assert.equal(error.exit, 1);
        return true;
      },
    );

    assert.equal(rawLock(dir).startedAt, held.startedAt, 'the held lock is unchanged');
    assert.equal(readEvents(dir).length, 1, 'the held event log is not truncated');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a stale or unparseable lock is reclaimed', () => {
  const dir = tempDir();
  try {
    writeFileSync(lockPath(dir), JSON.stringify({ command: 'old', startedAt: '2000-01-01T00:00:00.000Z', pid: -1, args: [] }));
    begin(dir, { command: 'check' });
    assert.equal(rawLock(dir).command, 'check');
    assert.equal(rawLock(dir).pid, process.pid);

    writeFileSync(lockPath(dir), '{ not json');
    begin(dir, { command: 'check' });
    assert.equal(rawLock(dir).command, 'check');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('isLocked reports only a live lock', () => {
  const dir = tempDir();
  try {
    assert.equal(isLocked(dir), false, 'no lock file');

    begin(dir, { command: 'check' });
    assert.equal(isLocked(dir), true, 'our own pid is alive');

    writeFileSync(lockPath(dir), JSON.stringify({ command: 'x', startedAt: '2000-01-01T00:00:00.000Z', pid: -1, args: [] }));
    assert.equal(isLocked(dir), false, 'a dead pid is not a lock');

    writeFileSync(lockPath(dir), 'not json');
    assert.equal(isLocked(dir), false, 'an unparseable lock is not a lock');

    end(dir);
    assert.equal(isLocked(dir), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('stage prints and logs the start and finish pair around fn', async () => {
  const dir = tempDir();
  try {
    begin(dir, { command: 'check' });
    const out = [];
    const run = { specDir: dir, out: (line) => out.push(line) };
    let outWhenRun = -1;

    const result = await stage('mechanical', 'specs/store-admin', run, () => {
      outWhenRun = out.length;
      return { findings: [{}, {}, {}, {}] };
    });

    assert.equal(outWhenRun, 1, 'the start line lands before fn runs');
    assert.equal(result.findings.length, 4, 'fn result is returned unchanged');
    assert.equal(out.length, 2, 'exactly one pair per call');
    assert.match(out[0], /^stage mechanical specs\/store-admin start \d{2}:\d{2}:\d{2}\n$/);
    assert.match(out[1], /^stage mechanical specs\/store-admin ok 4 findings \d+\.\d{2}s\n$/);

    const events = readEvents(dir);
    assert.equal(events.length, 2);
    assert.equal(events[0].event, 'stage');
    assert.equal(events[0].name, 'mechanical');
    assert.equal(events[0].target, 'specs/store-admin');
    assert.equal(events[0].state, 'started');
    assert.match(events[0].at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    assert.equal(events[1].state, 'finished');
    assert.equal(events[1].findings, 4);
    assert.equal(typeof events[1].elapsedMs, 'number');
    assert.equal('target' in events[1], false, 'the finished event carries no target');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('stage counts a number, an array or a findings array, and zero otherwise', async () => {
  const dir = tempDir();
  try {
    const run = { specDir: dir, out: () => {} };
    const cases = [
      [7, 7],
      [[{}, {}], 2],
      [{ findings: [{}, {}, {}] }, 3],
      [{ other: true }, 0],
      ['text', 0],
      [null, 0],
      [0, 0],
    ];
    for (const [value, expected] of cases) {
      await stage('mechanical', 'specs/x', run, () => value);
      assert.equal(readEvents(dir).at(-1).findings, expected, `count for ${JSON.stringify(value)}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('stage records a failed outcome and re-throws the same error', async () => {
  const dir = tempDir();
  try {
    const out = [];
    const run = { specDir: dir, out: (line) => out.push(line) };
    const failure = new Error('mechanical exploded');

    let caught;
    try {
      await stage('mechanical', 'specs/x', run, () => {
        throw failure;
      });
      assert.fail('stage must re-throw');
    } catch (error) {
      caught = error;
    }

    assert.equal(caught, failure, 'the same error instance is re-thrown');
    assert.equal(out.length, 2);
    assert.match(out[1], /^stage mechanical specs\/x failed \d+\.\d{2}s\n$/);

    const events = readEvents(dir);
    assert.equal(events.length, 2);
    assert.equal(events[1].state, 'failed');
    assert.equal(events[1].error, 'mechanical exploded');
    assert.equal(typeof events[1].elapsedMs, 'number');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('watch prints events appended after it starts and resolves when the lock goes', async () => {
  const dir = tempDir();
  try {
    begin(dir, { command: 'check' });
    const out = [];
    const watched = watch(dir, { intervalMs: 10, timeoutMs: 2000, out: (line) => out.push(line) });
    const timer = setTimeout(() => {
      appendEvent(dir, { event: 'stage', name: 'mechanical', target: 'specs/x', state: 'started', at: new Date().toISOString() });
      appendEvent(dir, { event: 'stage', name: 'mechanical', state: 'finished', elapsedMs: 12, findings: 2 });
      end(dir);
    }, 30);

    const code = await watched;
    clearTimeout(timer);

    assert.equal(code, 0, 'no recorded exit code resolves 0');
    assert.equal(out.length, 2, 'one line per event appended after the watcher started');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('watch prints the documented start line with the target and the finish line', async () => {
  const dir = tempDir();
  try {
    begin(dir, { command: 'check' });
    const out = [];
    const watched = watch(dir, { intervalMs: 10, timeoutMs: 2000, out: (line) => out.push(line) });
    const timer = setTimeout(() => {
      appendEvent(dir, { event: 'stage', name: 'mechanical', target: 'specs/store-admin', state: 'started', at: '2026-12-06T20:31:07.000Z' });
      appendEvent(dir, { event: 'stage', name: 'mechanical', state: 'finished', elapsedMs: 420, findings: 4 });
      end(dir);
    }, 30);

    const code = await watched;
    clearTimeout(timer);

    assert.equal(code, 0);
    assert.match(out[0], /^stage mechanical specs\/store-admin start \d{2}:\d{2}:\d{2}\n$/, 'the start line carries the target');
    assert.match(out[1], /^stage mechanical specs\/store-admin ok 4 findings 0\.42s\n$/, 'the finish line carries the count and the elapsed time');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('watch with json forwards each event as the raw line from the log', async () => {
  const dir = tempDir();
  try {
    begin(dir, { command: 'check' });
    const out = [];
    const watched = watch(dir, { json: true, intervalMs: 10, timeoutMs: 2000, out: (line) => out.push(line) });
    const event = { event: 'stage', name: 'mechanical', target: 'specs/x', state: 'started', at: new Date().toISOString() };
    const timer = setTimeout(() => {
      appendEvent(dir, event);
      end(dir);
    }, 30);

    const code = await watched;
    clearTimeout(timer);

    assert.equal(code, 0);
    assert.deepEqual(out, [readFileSync(path.join(dir, LOG_FILE), 'utf8')], 'stdout is the verbatim log line');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('watch settles on the last exit code when the lock goes in the same tick', async () => {
  const dir = tempDir();
  try {
    begin(dir, { command: 'check' });
    const watched = watch(dir, { intervalMs: 5, timeoutMs: 2000, out: () => {} });
    const timer = setTimeout(() => {
      appendEvent(dir, { event: 'stage', name: 'check', state: 'finished', elapsedMs: 3, findings: 0, exitCode: 2 });
      end(dir);
    }, 30);

    const code = await watched;
    clearTimeout(timer);

    assert.equal(code, 2, 'the exit code of the final event survives the lock removal');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('watch resolves the last exit code and a timeout resolves 1', async () => {
  const held = tempDir();
  const finished = tempDir();
  try {
    begin(held, { command: 'check' });
    const timedOut = await watch(held, { intervalMs: 5, timeoutMs: 40, out: () => {} });
    assert.equal(timedOut, 1, 'a lock that stays put times out');
    end(held);

    begin(finished, { command: 'check' });
    const watched = watch(finished, { intervalMs: 10, timeoutMs: 2000, out: () => {} });
    const timer = setTimeout(() => {
      appendEvent(finished, { event: 'stage', name: 'check', state: 'finished', elapsedMs: 1, findings: 0, exitCode: 1 });
      end(finished);
    }, 30);

    const code = await watched;
    clearTimeout(timer);
    assert.equal(code, 1, 'the last event exit code wins');
  } finally {
    rmSync(held, { recursive: true, force: true });
    rmSync(finished, { recursive: true, force: true });
  }
});

test('events and the lock carry no absolute path and no host name', async () => {
  const dir = tempDir();
  try {
    const run = begin(dir, { command: 'check', args: ['specs/store-admin'] });
    run.out = () => {};
    await stage('mechanical', 'specs/store-admin', run, () => [{}]);

    const eventText = JSON.stringify(readEvents(dir));
    const lockText = readFileSync(lockPath(dir), 'utf8');
    const escapedDir = JSON.stringify(dir).slice(1, -1);
    const host = hostname();

    for (const text of [eventText, lockText]) {
      assert.equal(text.includes(escapedDir), false, 'no absolute spec directory');
      assert.equal(text.includes(host), false, 'no host name');
    }
    for (const event of readEvents(dir)) {
      assert.equal('host' in event, false, 'no host field');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
