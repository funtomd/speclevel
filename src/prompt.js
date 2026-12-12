// The selection session: the only interactive surface the tool has. It receives its input and its
// output as streams, draws one checklist of the conventions it is given, and returns the marked
// conventions with whether the person confirmed. It writes no file, decides nothing and reads no
// environment, so every behaviour of it is reachable by feeding keystrokes into a stream.

const UP = '\x1b[A';
const DOWN = '\x1b[B';
const INTERRUPT = '\x03';
const SPACE = ' ';
const HINT = '  space toggle · enter confirm · ctrl-c abandon';

// One frame of the checklist: a pointer on the current row, one mark per convention, one hint line.
// The frame is what a redraw replaces, so its length is the height the cursor moves back up by.
function frame(items, cursor) {
  const rows = items.map(
    (item, index) => `${index === cursor ? '>' : ' '} [${item.marked ? 'x' : ' '}] ${item.id}`,
  );
  return [...rows, HINT];
}

/**
 * Run one selection session.
 *
 * `{ input, output, conventions, marked }`: the two streams, the convention ids to list, and the ids
 * that carry a mark before the first key. Resolves `{ marked, confirmed }`; `confirmed` is false for
 * an interrupt and for an input that ends without a confirmation, because neither is a choice.
 */
export function runSelection({ input, output, conventions = [], marked = [] }) {
  const items = conventions.map((id) => ({ id, marked: marked.includes(id) }));
  const raw = input.isTTY === true && typeof input.setRawMode === 'function';
  const terminal = output.isTTY === true;
  let cursor = 0;
  let pending = '';
  let drawn = 0;

  return new Promise((resolve) => {
    const write = (text) => output.write(text);

    // A terminal session keeps one checklist: a redraw moves back up over the previous frame and
    // rewrites its lines. A redirected output is drawn once, because it has no cursor to move.
    const draw = () => {
      if (drawn > 0 && !terminal) {
        return;
      }
      if (drawn > 0) {
        write(`\x1b[${drawn}A`);
      }
      const lines = frame(items, cursor);
      for (const line of lines) {
        write(terminal ? `\x1b[2K${line}\n` : `${line}\n`);
      }
      drawn = lines.length;
    };

    const finish = (confirmed) => {
      input.removeListener('data', onData);
      input.removeListener('end', onEnd);
      if (typeof input.pause === 'function') {
        input.pause();
      }
      if (raw) {
        input.setRawMode(false);
      }
      if (terminal && drawn > 0) {
        write('\n');
      }
      // A cancellation selects nothing: the marks of an abandoned session are not a choice.
      const marked = confirmed ? items.filter((item) => item.marked).map((item) => item.id) : [];
      resolve({ marked, confirmed });
    };

    const onData = (chunk) => {
      pending += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      while (pending.length > 0) {
        if (pending.startsWith(UP)) {
          pending = pending.slice(UP.length);
          cursor = Math.max(0, cursor - 1);
          draw();
          continue;
        }
        if (pending.startsWith(DOWN)) {
          pending = pending.slice(DOWN.length);
          cursor = Math.min(items.length - 1, cursor + 1);
          draw();
          continue;
        }
        if (pending === '\x1b' || pending === '\x1b[') {
          return; // an escape sequence split across two chunks arrives with the next one
        }
        const key = pending[0];
        pending = pending.slice(1);
        if (key === INTERRUPT) {
          finish(false);
          return;
        }
        if (key === SPACE) {
          items[cursor].marked = !items[cursor].marked;
          draw();
        } else if (key === '\r' || key === '\n') {
          finish(true);
          return;
        }
      }
    };

    // A stream that ends without an Enter is not a confirmation: the session is abandoned, and
    // nothing may be written, exactly as on an interrupt.
    const onEnd = () => finish(false);

    if (items.length === 0) {
      resolve({ marked: [], confirmed: true });
      return;
    }

    input.on('data', onData);
    input.on('end', onEnd);
    if (raw) {
      input.setRawMode(true);
    }
    if (typeof input.resume === 'function') {
      input.resume();
    }
    draw();
  });
}
