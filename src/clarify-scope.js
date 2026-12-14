// The clarify gate's scope: which `NEEDS CLARIFICATION` markers may refuse the clarify stage.
//
// A marker is judged only in an artifact of a stage that is already open — the first stage, or one
// whose predecessor is recorded — or in an artifact the author has touched. A template placeholder in
// a stage nobody has opened yet is silent, so an author records clarify before writing design,
// contracts and tasks instead of after. Unanswered grill questions are not scoped here: they always
// count, wherever they are asked.

import { STAGE_ARTIFACTS, stagesOf, stageState } from './stages.js';

const ARTIFACTS = Object.freeze({
  intent: 'intent.md',
  brief: 'brief.md',
  architecture: 'architecture.md',
  tasks: 'tasks.md',
  grill: 'grill.md',
});

function stagesOfArtifact(lane) {
  const map = STAGE_ARTIFACTS[lane] ?? STAGE_ARTIFACTS.heavy;
  const owned = new Map();
  for (const stage of stagesOf(lane)) {
    const artifact = map[stage];
    if (artifact === undefined || artifact === null) {
      continue;
    }
    if (!owned.has(artifact)) {
      owned.set(artifact, []);
    }
    owned.get(artifact).push(stage);
  }
  return owned;
}

// The first stage is open by definition; every later one opens when its predecessor is recorded.
function isOpen(primaryText, stages, stage) {
  const index = stages.indexOf(stage);
  if (index === -1) {
    return false;
  }
  if (index === 0) {
    return true;
  }
  return stageState(primaryText, stages[index - 1]) !== 'not started';
}

function normalize(text) {
  return String(text).replace(/\r\n/g, '\n').trimEnd();
}

// A file equal to what the scaffold writes is a template nobody has touched; anything else the author
// has edited. A missing template (a project copy that adds a file of its own) counts as touched.
function touched(text, expected) {
  return expected === null || normalize(text) !== normalize(expected);
}

/**
 * The files and contract entries the clarify check may read for one specification.
 *
 * `scaffold(relative, slug)` returns the text `new` would write for that specification-relative file,
 * or null when no such template exists. `unit` is the specification directory's name.
 */
export function clarifyScope({ lane, primaryText, files, contracts, unit, scaffold }) {
  const stages = stagesOf(lane);
  const owned = stagesOfArtifact(lane);
  const text = typeof primaryText === 'string' ? primaryText : '';
  const name = typeof unit === 'string' ? unit : '';
  const source = files !== null && typeof files === 'object' ? files : {};
  const scopedFiles = {};

  for (const [artifact, file] of Object.entries(ARTIFACTS)) {
    const body = source[artifact];
    if (typeof body !== 'string') {
      continue;
    }
    const owners = owned.get(artifact) ?? [];
    const open = owners.some((stage) => isOpen(text, stages, stage));
    if (open || touched(body, scaffold(file, name))) {
      scopedFiles[artifact] = body;
    }
  }

  const contractOpen = isOpen(text, stages, 'contracts');
  const scopedContracts = (Array.isArray(contracts) ? contracts : []).filter((entry) => {
    if (contractOpen) {
      return true;
    }
    return touched(entry.text, scaffold(entry.file, name));
  });

  return { files: scopedFiles, contracts: scopedContracts };
}
