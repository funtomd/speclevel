// The lifecycle guard against in-memory text (Requirements 18.1-18.9, 19.3-19.5).
//
// Every case here is a pure call: the guard parses a frontmatter block, decides
// and returns text, so no temporary directory and no process are involved. The
// command that owns the disk is proven in test/commands/transition.test.js.

import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';

import { CliError } from '../src/exit.js';
import { parseTasks } from '../src/markers.js';
import { transition } from '../src/lifecycle.js';

// The body after the closing `---`; the guard must return it byte for byte.
const BODY = '\n# Intent: demo\n\n## Scope\n\nOne visible behaviour.\n\n---\n\nNot frontmatter: body text.\n';

function frontmatter(status, overrides = {}) {
  const fields = {
    status,
    branch: '',
    started: '',
    shipped: '',
    archived: '',
    updated: '2026-12-06',
    revision: 1,
    ...overrides,
  };
  const lines = ['---'];
  for (const [key, value] of Object.entries(fields)) {
    lines.push(value === '' ? `${key}:` : `${key}: ${value}`);
  }
  lines.push('---');
  return `${lines.join('\n')}${BODY}`;
}

const OPEN_TASKS = parseTasks('# Tasks: demo\n\n- [ ] 1. Open task\n  - Files: `src/a.js`\n');
const CLOSED_TASKS = parseTasks('# Tasks: demo\n\n- [x] 1. Done task\n- [ ] 2. [M] Manual task\n');

function refusal(fn, code, exit) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof CliError, `expected a CliError, got ${error}`);
    assert.equal(error.code, code);
    assert.equal(error.exit, exit);
    return true;
  });
}

cases("a forward transition writes status and updated and keeps the body (+2)", {
  "a forward transition writes status and updated and keeps the body": () => {
  const source = frontmatter('grilled');
  const result = transition(source, { target: 'approved', today: '2026-12-07' });

  assert.equal(result.from, 'grilled');
  assert.equal(result.to, 'approved');
  assert.equal(result.changed, true);
  assert.match(result.text, /^status: approved$/m);
  assert.match(result.text, /^updated: 2026-12-07$/m);
  assert.ok(result.text.endsWith(BODY), 'every byte after the block is unchanged');
},
  "a lower ordinal is E_TRANSITION and exits 1": () => {
  const source = frontmatter('approved');
  refusal(() => transition(source, { target: 'grilled' }), 'E_TRANSITION', 1);
},
  "a transition to the current state is a no-op with no write": () => {
  const source = frontmatter('grilled');
  const result = transition(source, { target: 'grilled' });

  assert.equal(result.changed, false);
  assert.equal(result.from, 'grilled');
  assert.equal(result.to, 'grilled');
  assert.equal(result.text, source);
},
});



cases("a same-state start with the recorded branch is a no-op (+2)", {
  "a same-state start with the recorded branch is a no-op": () => {
  const source = frontmatter('in-progress', { branch: 'feature/x', started: '2026-12-01' });
  const result = transition(source, { target: 'in-progress', branch: 'feature/x', today: '2026-12-07' });

  assert.equal(result.changed, false);
  assert.equal(result.text, source);
},
  "a same-state start with a different branch is E_TRANSITION": () => {
  const source = frontmatter('in-progress', { branch: 'feature/old' });
  refusal(
    () => transition(source, { target: 'in-progress', branch: 'feature/new', today: '2026-12-07' }),
    'E_TRANSITION',
    1,
  );
},
  "a same-state ship with a different commit is E_TRANSITION": () => {
  const source = frontmatter('shipped', { branch: 'feature/x', shipped: 'aaaaaaa' });
  refusal(
    () => transition(source, { target: 'shipped', commit: 'bbbbbbb', today: '2026-12-07' }),
    'E_TRANSITION',
    1,
  );

  const same = transition(source, { target: 'shipped', commit: 'aaaaaaa', today: '2026-12-07' });
  assert.equal(same.changed, false);
  assert.equal(same.text, source);
},
});



cases("an unknown target and an unknown current state are E_BAD_STATE (+2)", {
  "an unknown target and an unknown current state are E_BAD_STATE": () => {
  refusal(() => transition(frontmatter('grilled'), { target: 'published' }), 'E_BAD_STATE', 2);
  // `superseded` needs `superseded_by`, which `status` cannot supply, so the
  // generic command refuses it at the target gate.
  refusal(() => transition(frontmatter('grilled'), { target: 'superseded' }), 'E_BAD_STATE', 2);
  refusal(() => transition(frontmatter('mystery'), { target: 'approved' }), 'E_BAD_STATE', 2);
},
  "draft is a legal target: current draft is unchanged, a higher state is E_TRANSITION": () => {
  const source = frontmatter('draft');
  const result = transition(source, { target: 'draft' });

  assert.equal(result.changed, false);
  assert.equal(result.from, 'draft');
  assert.equal(result.to, 'draft');
  assert.equal(result.text, source);

  refusal(() => transition(frontmatter('grilled'), { target: 'draft' }), 'E_TRANSITION', 1);
},
  "start writes the branch and the started date": () => {
  const source = frontmatter('approved');
  const result = transition(source, { target: 'in-progress', branch: 'feature/store', today: '2026-12-07' });

  assert.equal(result.changed, true);
  assert.match(result.text, /^status: in-progress$/m);
  assert.match(result.text, /^branch: feature\/store$/m);
  assert.match(result.text, /^started: 2026-12-07$/m);
  assert.ok(result.text.endsWith(BODY));
},
});



cases("start without a branch is E_NO_BRANCH and exits 2 (+2)", {
  "start without a branch is E_NO_BRANCH and exits 2": () => {
  refusal(() => transition(frontmatter('approved'), { target: 'in-progress' }), 'E_NO_BRANCH', 2);
},
  "ship from a specification that was never started is E_TRANSITION": () => {
  refusal(
    () => transition(frontmatter('grilled'), { target: 'shipped', commit: 'abcdef1', today: '2026-12-07' }),
    'E_TRANSITION',
    1,
  );
},
  "ship with neither a supplied nor a recorded commit is E_NO_COMMIT": () => {
  refusal(
    () => transition(frontmatter('in-progress', { branch: 'feature/x' }), { target: 'shipped' }),
    'E_NO_COMMIT',
    2,
  );
},
});



cases("ship writes the resolved commit (+2)", {
  "ship writes the resolved commit": () => {
  const source = frontmatter('in-progress', { branch: 'feature/x' });
  const result = transition(source, { target: 'shipped', commit: 'abcdef1', today: '2026-12-07' });

  assert.equal(result.changed, true);
  assert.match(result.text, /^status: shipped$/m);
  assert.match(result.text, /^shipped: abcdef1$/m);
  assert.match(result.text, /^branch: feature\/x$/m);
},
  "ship refuses while an amendment is open": () => {
  const source = frontmatter('in-progress', { branch: 'feature/x' });
  refusal(
    () => transition(source, {
      target: 'shipped',
      commit: 'abcdef1',
      amendments: [{ id: '001-open', status: 'draft' }],
      today: '2026-12-07',
    }),
    'E_AMEND_OPEN',
    1,
  );
},
  "an archive is blocked by an open task": () => {
  const source = frontmatter('shipped', { branch: 'feature/x', shipped: 'abcdef1' });
  refusal(
    () => transition(source, {
      target: 'archived',
      tasks: OPEN_TASKS,
      mechanical: { critical: 0 },
      today: '2026-12-07',
    }),
    'E_ARCHIVE_BLOCKED',
    1,
  );
},
});



cases("an archive is blocked by a critical finding and by non-zero blockers (+2)", {
  "an archive is blocked by a critical finding and by non-zero blockers": () => {
  const source = frontmatter('shipped', { branch: 'feature/x', shipped: 'abcdef1' });
  refusal(
    () => transition(source, { target: 'archived', tasks: CLOSED_TASKS, mechanical: { critical: 1 } }),
    'E_ARCHIVE_BLOCKED',
    1,
  );
  refusal(
    () => transition(frontmatter('shipped', {
      branch: 'feature/x', shipped: 'abcdef1', blockers: 2,
    }), { target: 'archived', tasks: CLOSED_TASKS, mechanical: { critical: 0 } }),
    'E_ARCHIVE_BLOCKED',
    1,
  );
},
  "an archive with every task done or manual and nothing blocking is allowed": () => {
  const source = frontmatter('shipped', {
    branch: 'feature/x', shipped: 'abcdef1', blockers: 0,
  });
  const result = transition(source, {
    target: 'archived',
    tasks: CLOSED_TASKS,
    mechanical: { critical: 0 },
    amendments: [{ id: '001-closed', status: 'applied' }, { id: '002-dropped', status: 'rejected' }],
    today: '2026-12-07',
  });

  assert.equal(result.changed, true);
  assert.match(result.text, /^status: archived$/m);
  assert.match(result.text, /^archived: 2026-12-07$/m);
  assert.match(result.text, /^branch: feature\/x$/m);
  assert.match(result.text, /^shipped: abcdef1$/m);
  assert.ok(result.text.endsWith(BODY));
},
  "an archive refuses while an amendment is open": () => {
  const source = frontmatter('shipped', { branch: 'feature/x', shipped: 'abcdef1' });
  refusal(
    () => transition(source, {
      target: 'archived',
      tasks: CLOSED_TASKS,
      mechanical: { critical: 0 },
      amendments: [{ id: '003-open', status: 'approved' }],
      today: '2026-12-07',
    }),
    'E_AMEND_OPEN',
    1,
  );
},
});



test('a text without a closed frontmatter block is E_IO', () => {
  refusal(() => transition('# Intent: demo\n', { target: 'approved' }), 'E_IO', 2);
});
