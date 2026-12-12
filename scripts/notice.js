// The install hook: one line, no question, no file. The choice of agents belongs to
// `speclevel init`, which needs a project to write into and a terminal to ask on; a lifecycle
// script has neither (--ignore-scripts silences it, a global install has no project, and its
// standard input is not guaranteed a terminal, so a prompt there would hang).
process.stdout.write('speclevel installed. Run: speclevel init\n');
