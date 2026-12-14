// The verb table and the pure helpers every reader of it shares.
//
// The table is the only list of verbs: `--help`, the dispatch and the README check all read
// `src/verbs/table.json` through this module, so there is no second copy to drift. The one read is
// that shipped file, lazy and cached, the way `src/lanes.js` reads its own; nothing here reads the
// project tree, spawns a process or prints.
//
// The door is a pure function: a row, the state a command measured, and a refusal or nothing. A
// refusal names the reason and the verb that fixes it, and the command that owns the fact decides
// when to print it and how it writes nothing after it. The codes are the ones `contracts/cli.md`
// states, and the line a refused command prints is the command's own error line
// (`R_HEAVY_TRIGGER: <reason> · run: <fix>`), so there is one refusal format and not two.

import { readFileSync } from 'node:fs';

const TABLE_URL = new URL('./verbs/table.json', import.meta.url);

let cached;

// The table, read once from the shipped file and cached.
export function verbTable() {
  if (cached === undefined) {
    cached = JSON.parse(readFileSync(TABLE_URL, 'utf8'));
  }
  return cached;
}

// The rows of a table, in the table's help order.
export function verbRows(table = verbTable()) {
  return Array.isArray(table?.verbs) ? table.verbs : [];
}

// The command token a person types: the first word of a row's usage. `amend apply` is one row
// whose command is `amend`, and an alias resolves to the same row instead of a second row.
export function findVerb(name, table = verbTable()) {
  const wanted = String(name ?? '');
  for (const row of verbRows(table)) {
    if (row.command === wanted) {
      return row;
    }
    if (Array.isArray(row.aliases) && row.aliases.includes(wanted)) {
      return row;
    }
  }
  return null;
}

// The dispatch tokens, in help order: `init`, `new`, ... `amend`, ... `context`.
export function verbCommands(table = verbTable()) {
  return verbRows(table).map((row) => row.command);
}

// The rows that get a generated slash command of their own: every row except `review`, which keeps
// the dedicated gate command, and any row that opts out with `command: false`.
export function chatCommandRows(table = verbTable()) {
  return verbRows(table).filter((row) => row.verb !== 'review' && row.command !== false);
}

// One row's generated command file name: `amend apply` -> `speclevel-amend-apply.md`.
export function chatCommandFile(row) {
  return `speclevel-${String(row.verb).replaceAll(' ', '-')}.md`;
}

// The implemented verbs, in the table's own order: the one list of names a profile is checked
// against, frozen so no reader can reorder or extend it. It equals the table as it stands, which is
// why a verb is "known" and "implemented" at once; a row lands here with the task that ships it.
export const verbs = Object.freeze(verbCommands());

// The only predicates on the registry. Every row of the table is implemented in this tree, so the
// two names carry one implementation; a caller reads whichever the question it answers sounds like.
export function isKnown(name) {
  return verbs.includes(String(name ?? ''));
}

export const isImplemented = isKnown;

// One line of the help text: the usages are aligned at 44 characters, and a usage longer than that
// keeps one space before its summary instead of running into it.
function pad(left, right) {
  if (left.length >= 44) {
    return `${left} ${right}`;
  }
  return `${left.padEnd(44)}${right}`;
}

// The `--help` text, rendered from the table so a row added or removed moves the help with it.
export function helpText(table = verbTable()) {
  const lines = ['speclevel', '', 'Commands:'];
  lines.push(pad('  speclevel --version', 'Print the package semver'));
  lines.push(pad('  speclevel --help', 'List the commands and the global flags'));
  for (const row of verbRows(table)) {
    lines.push(pad(`  speclevel ${row.usage}`, row.summary));
    const flags = Array.isArray(row.flags) ? row.flags : [];
    lines.push(`      flags: ${flags.length === 0 ? 'none' : flags.join(', ')}`);
  }
  lines.push('', 'Global flags:');
  lines.push(pad('  --dir <path>', 'Project root (default: .)'));
  lines.push(pad('  --profile <name>', 'Verb profile (default: expanded)'));
  lines.push(pad('  --json', 'Machine-readable output'));
  lines.push(pad('  --help', 'Usage text'));
  lines.push(pad('  --version', 'Semver line'));
  lines.push('');
  return lines.join('\n');
}

// One verb's own help: its usage line, its summary and the flags its row names, then the globals
// every verb accepts. `speclevel <verb> --help` prints it, so a caller reads the exact flags the
// dispatch accepts instead of guessing from the whole table.
export function verbHelp(row) {
  const flags = Array.isArray(row.flags) ? row.flags : [];
  const lines = [
    `speclevel ${row.usage}`,
    `  ${row.summary}`,
  ];
  if (typeof row.help === 'string' && row.help !== '') {
    lines.push(`  ${row.help}`);
  }
  lines.push(
    '',
    `Flags: ${flags.length === 0 ? 'none' : flags.join(', ')}`,
    'Global flags: --dir <path>, --profile <name>, --json, --help, --version',
    '',
  );
  return lines.join('\n');
}

// A refusal is a result of a precondition, not a fault: it names the code, the reason and the
// command that fixes the case.
function refusal(code, reason, fix) {
  return { code, reason, fix };
}

// The trigger ids of a measured trigger list, in the order they fired.
function triggerNames(triggers) {
  const names = [];
  for (const trigger of Array.isArray(triggers) ? triggers : []) {
    if (typeof trigger === 'string') {
      names.push(trigger);
    } else if (trigger !== null && typeof trigger === 'object') {
      names.push(String(trigger.id ?? trigger.fact ?? ''));
    }
  }
  return names.filter((name) => name !== '').join(', ');
}

// One rule per door a row can carry. A rule reads only the state it is given, so a state key a
// command did not measure leaves the door open instead of inventing a refusal.
const DOORS = Object.freeze({
  'spec-exists': (state, slug) => {
    const covered = state.coveredBy;
    if (covered === null || typeof covered !== 'object') {
      return null;
    }
    if (covered.status !== 'approved' && covered.status !== 'shipped') {
      return null;
    }
    return refusal(
      'R_SPEC_EXISTS',
      `an ${covered.status} specification already covers '${slug}'`,
      `speclevel raise ${slug} --kind scope-change --as <new-name>`,
    );
  },
  'heavy-trigger': (state, slug) => {
    const triggers = Array.isArray(state.triggers) ? state.triggers : [];
    if (triggers.length === 0) {
      return null;
    }
    return refusal(
      'R_HEAVY_TRIGGER',
      `the facts fire a heavy trigger: ${triggerNames(triggers)}`,
      `speclevel spec ${slug}`,
    );
  },
  'red-command': (state, slug) => {
    const recorded = state.redCommand;
    const failing = recorded !== null
      && typeof recorded === 'object'
      && Number.isInteger(recorded.exit)
      && recorded.exit !== 0;
    if (failing) {
      return null;
    }
    return refusal(
      'R_NO_RED_COMMAND',
      `no failing command with its exit code is recorded for '${slug}'`,
      `speclevel task ${slug}`,
    );
  },
  'raise-light': (state, slug) => {
    if (state.kind !== 'light') {
      return null;
    }
    const triggers = Array.isArray(state.triggers) ? state.triggers : [];
    if (triggers.length === 0) {
      return null;
    }
    return refusal(
      'R_HEAVY_TRIGGER',
      `raising to light is refused because the facts fire a heavy trigger: ${triggerNames(triggers)}`,
      `speclevel raise ${slug} --kind heavy`,
    );
  },
  'go-approved': (state, slug) => {
    if (typeof state.status === 'string' && state.status !== 'approved') {
      return refusal(
        'R_APPROVED',
        `the specification is ${state.status}, not approved`,
        `speclevel review ${slug}`,
      );
    }
    if (state.ready === false) {
      return refusal('R_NO_READY_TASK', 'the plan has no ready task', `speclevel plan ${slug}`);
    }
    return null;
  },
});

/**
 * The door: the row's preconditions against the state a command measured.
 *
 * Returns `null` when the precondition holds, or `{ code, reason, fix }` when it does not. The
 * state carries only measured facts, so a key left out keeps the door open; the command that owns
 * the fact is the one that supplies it and the one that calls this function.
 */
export function door(row, state = {}) {
  if (row === null || row === undefined || row.door === null || row.door === undefined) {
    return null;
  }
  const rule = DOORS[row.door];
  if (rule === undefined) {
    throw new Error(`unknown door rule: ${row.door}`);
  }
  const supplied = state !== null && typeof state === 'object' ? state : {};
  const slug = typeof supplied.slug === 'string' ? supplied.slug : '';
  return rule(supplied, slug);
}
