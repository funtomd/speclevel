// The stage-walk checker: `STAGES_INCOMPLETE` when `start` is attempted while a stage is below its
// required level. Pure: text and lane in, findings out.

import { makeFinding } from '../findings.js';
import { firstIncomplete, stageCommand, stageMode, stateLabel } from '../stages.js';

/**
 * Check the stage walk of one specification. The finding is reported only when the specification
 * is ready to start (`approved`): a draft or a grilled specification is still being authored, and a
 * specification already in progress may be closed.
 */
export function checkStages({ text, file = 'intent.md', lane = 'heavy', status = null, slug = '', stagesMode } = {}) {
  if (status !== 'approved') {
    return [];
  }
  const mode = stageMode(text, stagesMode);
  const missing = firstIncomplete({ text, lane, mode });
  if (missing === null) {
    return [];
  }
  const command = stageCommand(slug, missing.name, missing.state, missing.required, mode, lane);
  return [
    makeFinding(
      'STAGES_INCOMPLETE',
      file,
      null,
      `stage "${missing.name}" is ${stateLabel(missing.state)}, below its required level "${missing.required}"`
        + ` \u00b7 run: ${command}`,
    ),
  ];
}
