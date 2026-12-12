// Detection: which agent conventions a machine carries.
//
// Three readers arrive as ports, so this module is pure in the same sense as `src/schema.js`: it reads
// no environment, spawns nothing and writes nothing. The command that installs a convention owns the
// disk and decides what a probe means; a test hands it three functions and judges the answer.
//
// A convention is found by any of its directories inside the project, by the same directories under
// the home directory, or by its binary on the execution path. The binary is a field of the one table,
// which is why the third source reads no second list of command names.

import { AGENTS, kitDirectory } from './conventions.js';

// The directories one convention is found by: its kit directory, which earlier releases tested for,
// and every directory it writes into, so a project carrying only one of them still names it.
export function directoriesOf(row) {
  const candidates = [kitDirectory(row), row.skillsDir, row.agentsDir, row.commandsDir];
  const directories = [];
  for (const directory of candidates) {
    if (typeof directory === 'string' && directory !== '' && !directories.includes(directory)) {
      directories.push(directory);
    }
  }
  return directories;
}

function probe(fn) {
  return typeof fn === 'function' ? fn : () => false;
}

/**
 * Every convention the machine names, with the sources that named it, in the order of the one table.
 *
 * `projectExists(pathRelativeToProjectRoot)` and `homeExists(pathRelativeToHome)` answer whether one
 * directory exists; `onPath(binaryName)` answers whether the convention's binary is on the execution
 * path. Any one source is enough, and a convention found twice is reported once with both.
 */
export function detectAgents({ projectExists, homeExists, onPath } = {}) {
  const inProject = probe(projectExists);
  const inHome = probe(homeExists);
  const onExecutionPath = probe(onPath);

  const found = [];
  for (const row of AGENTS) {
    const directories = directoriesOf(row);
    const sources = [];
    if (directories.some((directory) => inProject(directory) === true)) {
      sources.push('project');
    }
    if (directories.some((directory) => inHome(directory) === true)) {
      sources.push('home');
    }
    if (typeof row.binary === 'string' && onExecutionPath(row.binary) === true) {
      sources.push('path');
    }
    if (sources.length > 0) {
      found.push({ id: row.id, sources });
    }
  }
  return found;
}
