import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseFrontmatter, setFields, stringifyBlock } from '../src/frontmatter.js';
import { resolveRef, commitOnly, changedSince, changedInCommit, showFileAt, trackedPaths, GitError } from '../src/git.js';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

cases("parseFrontmatter reads a well-formed block and lands exactly on the body (+2)", {
  "parseFrontmatter reads a well-formed block and lands exactly on the body": () => {
  const text = '---\nstatus: grilled\nbranch: feature/x\nupdated: 2026-12-06\n---\n\n# Intent\nbody\n';
  const parsed = parseFrontmatter(text);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.fields, { status: 'grilled', branch: 'feature/x', updated: '2026-12-06' });
  assert.equal(parsed.bodyStart, '---\nstatus: grilled\nbranch: feature/x\nupdated: 2026-12-06\n---\n'.length);
  assert.equal(text.slice(parsed.bodyStart), '\n# Intent\nbody\n');
},
  "parseFrontmatter trims, splits on the first colon and keeps the last duplicate": () => {
  const parsed = parseFrontmatter(
    '---\nspaced:   padded value  \nstamp: 2026-12-06T10:00:00Z\nbranch:\ndup: first\ndup: second\n---\nbody\n',
  );
  assert.equal(parsed.ok, true);
  assert.equal(parsed.fields.spaced, 'padded value');
  assert.equal(parsed.fields.stamp, '2026-12-06T10:00:00Z');
  assert.equal(parsed.fields.branch, '');
  assert.equal(parsed.fields.dup, 'second');
},
  "parseFrontmatter refuses every unparsable shape without throwing": () => {
  const cases = [
    '',
    'no block at all\nstatus: draft\n',
    '---\nstatus: draft\nbody without a closing line\n',
    'intro\n---\nstatus: draft\n---\nbody\n',
    '---x\nstatus: draft\n---\nbody\n',
  ];
  for (const text of cases) {
    assert.deepEqual(parseFrontmatter(text), { fields: {}, bodyStart: 0, ok: false });
  }
},
});



cases("parseFrontmatter tolerates an empty block and a block that ends the text (+2)", {
  "parseFrontmatter tolerates an empty block and a block that ends the text": () => {
  const empty = parseFrontmatter('---\n---\nbody\n');
  assert.deepEqual(empty.fields, {});
  assert.equal(empty.ok, true);
  assert.equal(empty.bodyStart, 8);
  const tail = parseFrontmatter('---\nstatus: draft\n---');
  assert.equal(tail.ok, true);
  assert.equal(tail.bodyStart, '---\nstatus: draft\n---'.length);
},
  "setFields returns every byte outside the block unchanged": () => {
  const body = 'Body with a --- fence\nkey: value\tand a tab\nnaïve café — dash\n\n# End\n';
  const text = `---\nstatus: draft\nowner: me\n---\n${body}`;
  assert.equal(
    setFields(text, { status: 'grilled', branch: 'main' }),
    `---\nstatus: grilled\nowner: me\nbranch: main\n---\n${body}`,
  );
},
  "setFields keeps an unknown key, collapses a duplicate and appends a new key": () => {
  const text = '---\nstatus: draft\ncustom: keep\nowner: first\nowner: second\n---\nbody\n';
  assert.equal(
    setFields(text, { status: 'approved', extra: 'yes' }),
    '---\nstatus: approved\ncustom: keep\nowner: second\nextra: yes\n---\nbody\n',
  );
},
});



cases("setFields writes empty values as bare keys and other values verbatim (+2)", {
  "setFields writes empty values as bare keys and other values verbatim": () => {
  const out = setFields('---\nstatus: draft\n---\nbody\n', {
    branch: null,
    started: '',
    shipped: undefined,
    note: 'two  spaces kept',
  });
  assert.equal(
    out,
    '---\nstatus: draft\nbranch:\nstarted:\nshipped:\nnote: two  spaces kept\n---\nbody\n',
  );
  assert.equal(parseFrontmatter(out).fields.shipped, '');
},
  "setFields is idempotent": () => {
  const patch = { status: 'grilled', branch: 'main' };
  const once = setFields('---\nstatus: draft\n---\nbody\n', patch);
  assert.equal(setFields(once, patch), once);
},
  "setFields keeps CRLF line endings inside the block": () => {
  const out = setFields('---\r\nstatus: draft\r\n---\r\nbody line\r\n', { status: 'grilled' });
  assert.equal(out, '---\r\nstatus: grilled\r\n---\r\nbody line\r\n');
  assert.equal(out.replace(/\r\n/g, '').includes('\n'), false);
},
});



cases("setFields creates a block at the very start and leaves the body untouched (+2)", {
  "setFields creates a block at the very start and leaves the body untouched": () => {
  const body = 'intro\n---\nnot a block\n';
  assert.equal(setFields(body, { status: 'draft' }), `---\nstatus: draft\n---\n${body}`);
},
  "stringifyBlock renders both delimiters and the empty-value form": () => {
  assert.equal(stringifyBlock({ status: 'draft', branch: '' }), '---\nstatus: draft\nbranch:\n---');
},
  "resolveRef resolves HEAD here and returns null for an unknown ref": () => {
  assert.match(resolveRef('HEAD', root), /^[0-9a-f]{40}$/);
  assert.equal(resolveRef('no-such-ref-xyz', root), null);
},
});



cases("commitOnly refuses an empty path list with E_GIT (+2)", {
  "commitOnly refuses an empty path list with E_GIT": () => {
  assert.throws(() => commitOnly([], 'message', root), (error) => {
    assert.ok(error instanceof GitError);
    assert.equal(error.code, 'E_GIT');
    assert.equal(error.exit, 2);
    return true;
  });
},
  "trackedPaths answers the index, keeps the given order and spawns nothing for an empty list": () => {
  assert.deepEqual(trackedPaths(['package.json'], root), ['package.json']);
  assert.deepEqual(trackedPaths(['package.json', 'no/such/tracked-file.txt'], root), ['package.json']);
  assert.deepEqual(trackedPaths(['no/such/tracked-file.txt'], root), []);
  // A cwd git cannot run in proves the empty list never reaches the process; a spawn would be E_GIT.
  assert.deepEqual(trackedPaths([], path.join(root, 'no-such-directory')), []);
},
  "changedInCommit returns paths, and both readers fail with E_GIT on a bad ref": () => {
  const files = changedInCommit('HEAD', root);
  assert.ok(Array.isArray(files));
  for (const file of files) assert.equal(typeof file, 'string');
  const badRefCalls = [() => changedSince('no-such-ref-xyz', root), () => changedInCommit('no-such-ref-xyz', root)];
  for (const call of badRefCalls) {
    assert.throws(call, (error) => {
      assert.equal(error.name, 'CliError');
      assert.equal(error.code, 'E_GIT');
      assert.equal(error.exit, 2);
      return true;
    });
  }
},
});



cases("showFileAt reads the stored text at a revision and answers null when the path is absent (+2)", {
  "showFileAt reads the stored text at a revision and answers null when the path is absent": () => {
  const text = showFileAt('package.json', 'HEAD', root);
  assert.equal(typeof text, 'string');
  assert.match(text, /"name": "speclevel"/);
  assert.equal(showFileAt('no/such/file-at-head.txt', 'HEAD', root), null);
  assert.equal(showFileAt('package.json', 'no-such-ref-xyz', root), null);
},
  "a leading byte-order mark is ignored by the frontmatter parse": () => {
  const parsed = parseFrontmatter('\uFEFF---\nstatus: grilled\nbranch: feature/x\n---\nbody\n');
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.fields, { status: 'grilled', branch: 'feature/x' });
  assert.equal(parsed.bodyStart, '---\nstatus: grilled\nbranch: feature/x\n---\n'.length);
},
  "setFields drops a leading byte-order mark rather than carrying it into the rewrite": () => {
  const next = setFields('\uFEFF---\nstatus: grilled\n---\nbody\n', { status: 'approved' });
  assert.equal(next.startsWith('\uFEFF'), false);
  assert.match(next, /^---\nstatus: approved\n---\n/);
},
});
