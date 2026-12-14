// The stage walk: a specification is reviewed one part at a time, the agent first and the human
// after it. Pure state helpers shared by the checker, the `stage` command and `start`.
//
// The state lives in the primary artifact's frontmatter, one line per stage:
// `stage-<name>: agent|human` (absent means not started). Only `requirements` asks the human by
// default; `"stages": "walk"` (configuration or a specification's own `stages:` field) asks the
// human on every stage.

import { parseFrontmatter } from './frontmatter.js';

export const STAGE_SETS = Object.freeze({
  heavy: Object.freeze(['intent', 'requirements', 'clarify', 'design', 'contracts', 'tasks']),
  light: Object.freeze(['requirements']),
});

// One line per stage: what the stage must contain.
export const STAGE_DESCRIPTIONS = Object.freeze({
  intent: 'the request, the goal, the non-goals',
  requirements: 'every criterion names its proof',
  clarify: 'questions and the answers they got',
  design: 'the components, the data model and the error model',
  contracts: 'the interfaces and every error code with its condition',
  tasks: 'the plan, its waves and its verification',
});

// The `--only=` artifact `check --stage <name>` narrows to for each stage.
export const STAGE_ARTIFACTS = Object.freeze({
  heavy: Object.freeze({
    intent: 'intent',
    requirements: 'intent',
    clarify: 'grill',
    design: 'architecture',
    contracts: 'contracts',
    tasks: 'tasks',
  }),
  light: Object.freeze({
    requirements: 'brief',
  }),
});

export const STAGE_STATES = Object.freeze(['not started', 'agent', 'human']);

const STATE_VALUE = Object.freeze({ 'not started': 0, agent: 1, human: 2 });

export function stagesOf(lane) {
  return STAGE_SETS[lane] ?? STAGE_SETS.heavy;
}

export function descriptionOf(stage) {
  return STAGE_DESCRIPTIONS[stage] ?? '';
}

export function artifactOfStage(lane, stage) {
  const map = STAGE_ARTIFACTS[lane] ?? STAGE_ARTIFACTS.heavy;
  return map[stage] ?? null;
}

// The stage-walk mode in force: the specification's own `stages:` field wins over the project
// configuration, and an absent or unknown value is the default `light` (the single human gate on
// `requirements`).
export function stageMode(primaryText, configStages) {
  const parsed = parseFrontmatter(typeof primaryText === 'string' ? primaryText : '');
  const local = parsed.ok && typeof parsed.fields.stages === 'string' ? parsed.fields.stages.trim() : '';
  const value = local !== '' ? local : (typeof configStages === 'string' ? configStages : 'light');
  return value === 'walk' ? 'walk' : 'light';
}

// The state of one stage from the primary artifact's frontmatter.
export function stageState(text, stage) {
  const parsed = parseFrontmatter(typeof text === 'string' ? text : '');
  if (!parsed.ok) {
    return 'not started';
  }
  const raw = parsed.fields[`stage-${stage}`];
  const value = typeof raw === 'string' ? raw.trim() : '';
  return value === 'agent' || value === 'human' ? value : 'not started';
}

// Every stage of the lane with its state, in order.
export function stageStates(text, lane) {
  return stagesOf(lane).map((name) => ({ name, state: stageState(text, name) }));
}

// The level a stage requires: `human` on `requirements` (or every stage under `walk`), `agent`
// everywhere else.
export function requiredLevel(stage, mode) {
  if (mode === 'walk') {
    return 'human';
  }
  return stage === 'requirements' ? 'human' : 'agent';
}

export function meetsLevel(state, required) {
  return (STATE_VALUE[state] ?? 0) >= (STATE_VALUE[required] ?? 0);
}

// The first stage below its required level, or null when every stage is complete.
export function firstIncomplete({ text, lane, mode }) {
  const stages = stagesOf(lane);
  for (let index = 0; index < stages.length; index += 1) {
    const name = stages[index];
    const state = stageState(text, name);
    const required = requiredLevel(name, mode);
    if (!meetsLevel(state, required)) {
      return { name, state, required, index };
    }
  }
  return null;
}

// The command that moves a stage one step from its current state.
export function stageCommand(slug, name, state, required, mode, lane = 'heavy') {
  if (state === 'not started') {
    if (lane === 'light' && required === 'human') {
      return `speclevel stage ${slug} ${name} --human --note "<why>"`;
    }
    return `speclevel stage ${slug} ${name} --agent`;
  }
  if (state === 'agent' && required === 'human') {
    return `speclevel stage ${slug} ${name} --human --note "<why>"`;
  }
  if (state === 'human') {
    return `speclevel stage ${slug}`;
  }
  return `speclevel stage ${slug} ${name} --agent`;
}

export function stateLabel(state) {
  return STAGE_STATES.includes(state) ? state : 'not started';
}
