// Case tables over plain node:test. A family of related cases registers one test
// and runs each row through the same runner; a failure names the row it came from.

import test from 'node:test';

export function cases(title, entries, check = (run) => run()) {
  test(title, async () => {
    for (const [label, row] of Object.entries(entries)) {
      try {
        await check(row);
      } catch (error) {
        if (error instanceof Error) {
          error.message = `${label}: ${error.message}`;
        }
        throw error;
      }
    }
  });
}
