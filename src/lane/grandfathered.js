// The grandfather data of the light lane's plan rule.
//
// The rule "a light specification carries tasks.md" is retroactive, and two units were written
// before it. They are exempt by a shipped data file, `src/lane/grandfathered.json`, read here the
// way `src/lanes.js` reads its trigger table: lazily, once, cached. The table states one cut-off
// date and one row per unit, each with the slug, the `started` date the row records and the reason
// it is excused.
//
// A row is valid only while three things hold: the directory exists, the unit's own `started` is a
// date not later than the cut-off, and the unit carries no plan. The middle condition is the one that
// keeps the list from growing: a unit written after the cut-off can never be added, because its
// own start date would be later than `since`, and a unit whose start cannot be read at all is not
// proved to be old enough, so it is not exempt either. The third condition makes the list shrink by
// itself as a unit is rewritten; a row that fails any condition is a dead row, and the grandfather's
// own test refuses it rather than letting it pass silently.

import { readFileSync } from 'node:fs';

const TABLE_URL = new URL('./grandfathered.json', import.meta.url);

let cached;

/** The grandfather table, read once from the shipped file and cached. */
export function grandfatherTable() {
  if (cached === undefined) {
    cached = JSON.parse(readFileSync(TABLE_URL, 'utf8'));
  }
  return cached;
}

// An ISO calendar date, or null. The comparison is lexical because an ISO date sorts as its
// calendar order, which is exactly what "not later than the cut-off" means.
function isoDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())
    ? value.trim()
    : null;
}

/**
 * True when `unit` is exempt from the light lane's `tasks.md` requirement.
 *
 * `unit` is the directory name under the specification root; `started` is the value the unit's
 * own frontmatter carries: an absent or unparsable value is not a date and excuses nothing, because
 * a unit whose start cannot be read could have been written after the cut-off; `hasTasks` is true
 * when the unit now carries a plan, in which case no exemption is needed and the row is dead.
 *
 * A row whose own `started` is later than the cut-off is invalid and excuses nothing.
 */
export function isGrandfathered({ unit, started = null, hasTasks = false } = {}) {
  if (typeof unit !== 'string' || unit.trim() === '') {
    return false;
  }
  const table = grandfatherTable();
  const since = isoDate(table === null || table === undefined ? null : table.since);
  if (since === null || !Array.isArray(table.units)) {
    return false;
  }
  if (hasTasks === true) {
    return false;
  }
  const row = table.units.find((entry) => entry !== null && typeof entry === 'object' && entry.unit === unit);
  if (row === undefined) {
    return false;
  }
  const rowStarted = isoDate(row.started);
  if (rowStarted === null || rowStarted > since) {
    return false;
  }
  const unitStarted = isoDate(started);
  if (unitStarted === null || unitStarted > since) {
    return false;
  }
  return true;
}
