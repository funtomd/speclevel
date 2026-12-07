// The delegation interface: the three operations a caller may inject, and the
// adapter a session uses when no binding is configured (Requirement 24,
// contracts/delegation.md).
//
// Harness neutrality is the point of this module. It ships the shape and the
// in-place adapter, imports nothing, and names no external harness, framework or
// runner: a binding lives in its own repository, implements the three
// operations and is injected by the caller. `resolveBinding` is the only place
// such an object is recognised, and this module implements no policy beyond the
// adapter - the execution codes of the contract are reported by the skill.
//
// The envelope references the bundle object `src/context.js` builds, so the
// shape is described here in a comment rather than imported:
//   { spec, task, bundle, files: string[], owner: string, cwd: string }

/**
 * @typedef {Object} Delegation
 * @property {(env: TaskEnvelope) => Promise<Handle>} spawn
 * @property {(handle: Handle) => Promise<ExecutorResult>} wait
 * @property {(result: ExecutorResult) => Promise<TaskOutcome>} collect
 *
 * @typedef {Object} TaskEnvelope   { spec, task, bundle, files: string[], owner: string, cwd: string }
 * @typedef {Object} ExecutorResult { exitCode: number, log: string, changedFiles: string[] }
 * @typedef {Object} TaskOutcome    { task, status: 'done'|'failed'|'skipped', exitCode, log }
 * @typedef {Object} Handle         { task, owner }
 */

// The three operations a binding must implement, each as an own function.
const OPERATIONS = Object.freeze(['spawn', 'wait', 'collect']);

// The note a session reports when it performs the work itself: a note, never a
// failure, so a zero exit is still a completed task.
const NO_BINDING_NOTE = 'D_NO_BINDING: the run works in place; no executor was spawned';

function isObject(value) {
  return typeof value === 'object' && value !== null;
}

// A binding counts only when all three operations are functions the object owns:
// a half-implemented or inherited operation is not a binding.
function implementsAll(binding) {
  if (!isObject(binding) || Array.isArray(binding)) {
    return false;
  }
  return OPERATIONS.every(
    (name) => Object.prototype.hasOwnProperty.call(binding, name) && typeof binding[name] === 'function',
  );
}

/**
 * The injected binding when `env.binding` implements all three operations, else
 * `null`. Never throws: a missing or malformed environment is simply no binding.
 */
export function resolveBinding(env) {
  if (!isObject(env)) {
    return null;
  }
  const binding = env.binding;
  return implementsAll(binding) ? binding : null;
}

/**
 * The adapter a session uses when no binding is configured. It works in place:
 * `spawn` resolves a handle naming the task, `wait` reports the work as finished
 * at once because this session performed it, and `collect` normalises the result
 * with `D_NO_BINDING` as a note on the log.
 */
export function localDelegation(env) {
  const seed = isObject(env) ? env : {};
  let current = { task: seed.task, owner: seed.owner };

  async function spawn(nextEnv) {
    const source = isObject(nextEnv) ? nextEnv : seed;
    current = { task: source.task, owner: source.owner };
    return { ...current };
  }

  // Nothing was spawned, so there is nothing to block on: the handle only names
  // the task this session performs itself.
  async function wait() {
    return { exitCode: 0, log: '', changedFiles: [] };
  }

  async function collect(result) {
    const value = isObject(result) ? result : {};
    const exitCode = value.exitCode;
    const log = typeof value.log === 'string' ? value.log : '';
    return {
      task: current.task,
      status: exitCode === 0 ? 'done' : 'failed',
      exitCode,
      log: log === '' ? NO_BINDING_NOTE : `${NO_BINDING_NOTE}\n${log}`,
    };
  }

  return { note: 'D_NO_BINDING', spawn, wait, collect };
}
