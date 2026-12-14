// Run-state proofs: the lock, the stage pair and the --watch tail (Requirement 25).

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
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

// Move a file's mtime backwards (and forwards never), so a broken lock can look
// older than the stale threshold the claim trusts.
function ageFile(file, ms) {
  const when = new Date(Date.now() - ms);
  utimesSync(file, when, when);
}

cases("begin writes the four-field header and end removes the lock (+2)", {
  "begin writes the four-field header and end removes the lock": () => {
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
    assert.equal(readEvents(dir).length, 0, 'end without an exit code writes no run event');
    end(dir); // absent is not an error
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a live lock refuses the second begin and leaves the held run untouched": () => {
  const dir = tempDir();
  try {
    const held = begin(dir, { command: 'check' });
    appendEvent(dir, { event: 'stage', name: 'mechanical', state: 'started' });
    const lockBefore = readFileSync(lockPath(dir), 'utf8');
    const logBefore = readFileSync(path.join(dir, LOG_FILE), 'utf8');

    assert.throws(
      () => begin(dir, { command: 'check' }),
      (error) => {
        assert.ok(error instanceof CliError);
        assert.equal(error.code, 'E_RUN_ACTIVE');
        assert.equal(error.exit, 1);
        return true;
      },
    );

    // Two runs cannot both hold the specification: the refused claim changed
    // nothing, so the events the holder wrote are still there, byte for byte.
    assert.equal(readFileSync(lockPath(dir), 'utf8'), lockBefore, 'the held lock file is unchanged');
    assert.equal(readFileSync(path.join(dir, LOG_FILE), 'utf8'), logBefore, 'the held event log is unchanged');
    assert.equal(rawLock(dir).startedAt, held.startedAt, 'the held lock is unchanged');
    assert.equal(readEvents(dir).length, 1, 'the held event log is not truncated');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a stale or broken-but-old lock is reclaimed and the new run owns the log": () => {
  const dir = tempDir();
  try {
    writeFileSync(path.join(dir, LOG_FILE), '{"event":"stage","name":"old","state":"finished"}\n');
    writeFileSync(lockPath(dir), JSON.stringify({ command: 'old', startedAt: '2000-01-01T00:00:00.000Z', pid: -1, args: [] }));
    begin(dir, { command: 'check' });
    assert.equal(rawLock(dir).command, 'check');
    assert.equal(rawLock(dir).pid, process.pid);
    assert.deepEqual(readEvents(dir), [], 'the reclaimed run truncates the previous log');

    writeFileSync(path.join(dir, LOG_FILE), '{"event":"stage","name":"old","state":"finished"}\n');
    writeFileSync(lockPath(dir), '{ not json');
    ageFile(lockPath(dir), 60 * 1000);
    begin(dir, { command: 'check' });
    assert.equal(rawLock(dir).command, 'check');
    assert.deepEqual(readEvents(dir), [], 'an old unparsable lock is reclaimed and its log replaced');

    writeFileSync(path.join(dir, LOG_FILE), '{"event":"stage","name":"old","state":"finished"}\n');
    writeFileSync(lockPath(dir), '');
    ageFile(lockPath(dir), 60 * 1000);
    begin(dir, { command: 'check' });
    assert.equal(rawLock(dir).command, 'check');
    assert.deepEqual(readEvents(dir), [], 'an old empty lock is reclaimed and its log replaced');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("a fresh empty or unparsable lock is treated as live and never reclaimed (+2)", {
  "a fresh empty or unparsable lock is treated as live and never reclaimed": () => {
  const dir = tempDir();
  try {
    writeFileSync(lockPath(dir), '');
    assert.throws(
      () => begin(dir, { command: 'check' }),
      (error) => {
        assert.ok(error instanceof CliError);
        assert.equal(error.code, 'E_RUN_ACTIVE');
        return true;
      },
    );
    assert.equal(readFileSync(lockPath(dir), 'utf8'), '', 'the half-written lock is still there');
    assert.equal(existsSync(path.join(dir, LOG_FILE)), false, 'a refused claim writes no log');

    writeFileSync(lockPath(dir), '{ not json');
    assert.throws(() => begin(dir, { command: 'check' }), (error) => error.code === 'E_RUN_ACTIVE');
    assert.equal(readFileSync(lockPath(dir), 'utf8'), '{ not json', 'the young broken lock is untouched');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "begin publishes the header whole and leaves no temp file behind": () => {
  const dir = tempDir();
  try {
    // A stale lock forces the reclaim path, and the publish right after it must still
    // land a complete header in one step.
    writeFileSync(lockPath(dir), JSON.stringify({ command: 'old', startedAt: '2000-01-01T00:00:00.000Z', pid: -1, args: [] }));
    const run = begin(dir, { command: 'check', args: ['specs/x'] });

    const header = JSON.parse(readFileSync(lockPath(dir), 'utf8'));
    assert.deepEqual(Object.keys(header), ['command', 'startedAt', 'pid', 'args'], 'the lock never reads half-written');
    assert.equal(header.command, 'check');
    assert.equal(header.pid, process.pid);
    assert.deepEqual(run, header);
    assert.deepEqual(readdirSync(dir).sort(), [LOG_FILE, RUN_FILE].sort(), 'no temp file survives the claim');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a fresh begin claims the lock exclusively and starts with an empty log": () => {
  const dir = tempDir();
  try {
    // No lock and no log: the exclusive create has nobody to race and succeeds.
    const run = begin(dir, { command: 'check' });
    assert.equal(rawLock(dir).pid, process.pid);
    assert.equal(existsSync(path.join(dir, LOG_FILE)), true, 'the log exists as soon as the run is claimed');
    assert.deepEqual(readEvents(dir), []);

    appendEvent(dir, { event: 'stage', name: 'old', state: 'finished', ok: true });
    end(dir);
    begin(dir, { command: 'check' });
    assert.deepEqual(readEvents(dir), [], 'a later run never inherits the previous log');
    assert.equal(run.command, 'check');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("isLocked reports only a live lock (+2)", {
  "isLocked reports only a live lock": () => {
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
},
  "stage prints and logs the start and finish pair around fn": async () => {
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
    assert.equal(events[1].ok, true, 'a stage that returns is ok');
    assert.equal(events[1].findings, 4);
    assert.equal(typeof events[1].elapsedMs, 'number');
    assert.equal('target' in events[1], false, 'the finished event carries no target');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "stage counts a number, an array or a findings array, and zero otherwise": async () => {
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
},
});



cases("stage records a failed outcome as finished with ok:false and re-throws the same error (+2)", {
  "stage records a failed outcome as finished with ok:false and re-throws the same error": async () => {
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
    assert.equal(events[1].state, 'finished', 'failure is not a third state');
    assert.equal(events[1].ok, false, 'failure is read from ok');
    assert.equal(events[1].error, 'mechanical exploded');
    assert.equal(typeof events[1].elapsedMs, 'number');
    assert.equal('findings' in events[1], false);
    for (const event of events) {
      assert.notEqual(event.state, 'failed', 'the state vocabulary is started and finished only');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "watch prints events appended after it starts and resolves when the lock goes": async () => {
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
},
  "watch prints the documented start line with the target and the finish line": async () => {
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
},
});



cases("watch with json forwards each event as the raw line from the log (+2)", {
  "watch with json forwards each event as the raw line from the log": async () => {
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
},
  "a run ends with its exit code and the watcher resolves with it": async () => {
  const dir = tempDir();
  try {
    begin(dir, { command: 'check' });
    const out = [];
    const watched = watch(dir, { intervalMs: 10, timeoutMs: 2000, out: (line) => out.push(line) });

    // The chain a real run drives: a stage pair, then the run event written by
    // `end`, then the lock disappears.
    appendEvent(dir, { event: 'stage', name: 'mechanical', target: 'specs/x', state: 'started', at: new Date().toISOString() });
    appendEvent(dir, { event: 'stage', name: 'mechanical', state: 'finished', elapsedMs: 12, ok: true, findings: 2 });
    end(dir, { exitCode: 3 });

    const code = await watched;

    assert.equal(code, 3, 'the exit code of the run event, not 0');
    assert.equal(out.length, 3, 'the stage pair and the run event');
    assert.match(out[0], /^stage mechanical specs\/x start \d{2}:\d{2}:\d{2}\n$/);
    assert.match(out[1], /^stage mechanical specs\/x ok 2 findings 0\.01s\n$/);
    assert.match(out[2], /^run finished\n$/, 'the run event forwards as one line');
    assert.deepEqual(readEvents(dir).at(-1), { event: 'run', state: 'finished', exitCode: 3 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a failing run resolves with its own exit code, not 0": async () => {
  const dir = tempDir();
  try {
    const run = begin(dir, { command: 'check' });
    run.out = () => {};
    const watched = watch(dir, { intervalMs: 10, timeoutMs: 2000, out: () => {} });

    await assert.rejects(stage('mechanical', 'specs/x', run, () => {
      throw new Error('boom');
    }), /boom/);
    end(dir, { exitCode: 1 });

    const code = await watched;

    assert.equal(code, 1, 'a failed run does not resolve 0');
    const events = readEvents(dir);
    assert.equal(events[0].state, 'started');
    assert.equal(events[1].state, 'finished');
    assert.equal(events[1].ok, false);
    assert.equal(events.at(-1).exitCode, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("a timeout resolves 1 while the lock is still held (+1)", {
  "a timeout resolves 1 while the lock is still held": async () => {
  const held = tempDir();
  try {
    begin(held, { command: 'check' });
    const timedOut = await watch(held, { intervalMs: 5, timeoutMs: 40, out: () => {} });
    assert.equal(timedOut, 1, 'a lock that stays put times out');
    end(held);
  } finally {
    rmSync(held, { recursive: true, force: true });
  }
},
  "events and the lock carry no absolute path and no host name": async () => {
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
},
});
