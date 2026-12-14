// The single exit-code API. Every command imports its codes and its refusals from here.

export const EXIT_OK = 0;
export const EXIT_FINDINGS = 1;
export const EXIT_ERROR = 2;

// The ten refusals that are not a fault: they report a state, so they exit 1, not 2.
export const REFUSAL_CODES = Object.freeze([
  'E_SPEC_EXISTS',
  'E_RUN_ACTIVE',
  'E_TRANSITION',
  'E_ARCHIVE_BLOCKED',
  'E_TASK_CLAIMED',
  'E_TASK_STATE',
  'E_TASK_FOREIGN',
  'E_TASK_MANUAL',
  'E_DIRTY',
  'D_NOT_READY',
]);

// A refusal exits 1; every other execution code is a fault and exits 2.
export function exitFor(code) {
  return REFUSAL_CODES.includes(code) ? EXIT_FINDINGS : EXIT_ERROR;
}

// An execution error a command raises; the boundary prints it as `<CODE>: <description>`.
export class CliError extends Error {
  constructor(code, description, exit) {
    super(description);
    this.name = 'CliError';
    this.code = code;
    this.description = description;
    this.exit = exit === undefined ? exitFor(code) : exit;
  }

  toString() {
    return `${this.code}: ${this.description}`;
  }
}
