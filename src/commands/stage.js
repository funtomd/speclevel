// `stage`: walk a specification one part at a time. The agent reviews a stage and records its round
// (`kind: stage:<name>`), the human approves it with a note, and only then does the next stage open.
//
// The state lives in the primary artifact's frontmatter as `stage-<name>: agent|human`. The command
// calls no model: the review round is written by the reviewing agent, and this verb only reads it.

import path from 'node:path';

import { discoverSpecs, primaryArtifact } from '../checker/discover.js';
import { checkClarifyMarkers, checkGrill } from '../checker/grill.js';
import { clarifyScope } from '../clarify-scope.js';
import { parseRounds } from '../checker/review.js';
import { readConfig, resolveSpecsDir } from '../config.js';
import { CliError, EXIT_FINDINGS, EXIT_OK } from '../exit.js';
import { parseFrontmatter, removeFields, setFields } from '../frontmatter.js';
import { readText, writeAtomic } from '../fs-utils.js';
import { substitute, templateText } from '../templates.js';
import {
  artifactOfStage,
  descriptionOf,
  firstIncomplete,
  meetsLevel,
  requiredLevel,
  stageCommand,
  stageMode,
  stageState,
  stageStates,
  stagesOf,
  stateLabel,
} from '../stages.js';
import { createTree } from '../tree.js';
import { checkTree, specLane } from '../checker/index.js';
import { projectDataFor, clarifyScopeFor } from './check.js';
import { renderLine, specRow } from './list.js';

const REVIEW_FILE = 'review.md';

function usage(description) {
  return new CliError('E_USAGE', description);
}

function refusal(code, description, fix) {
  const suffix = fix === undefined ? '' : ` \u00b7 run: ${fix}`;
  return new CliError(code, `${description}${suffix}`, EXIT_FINDINGS);
}

function parseArgs(argv) {
  const positionals = [];
  let specsDir;
  let note;
  let agent = false;
  let human = false;
  let reopen = false;
  const tokens = Array.isArray(argv) ? argv.map(String) : [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === '--agent') {
      agent = true;
    } else if (token === '--human') {
      human = true;
    } else if (token === '--reopen') {
      reopen = true;
    } else if (token === '--note' || token.startsWith('--note=') || token === '--reason' || token.startsWith('--reason=')) {
      const name = token.startsWith('--reason') ? '--reason' : '--note';
      const value = token === name ? tokens[index + 1] : token.slice(`${name}=`.length);
      if (value === undefined) {
        throw usage(`missing value for '${name}'`);
      }
      note = value;
      if (token === name) {
        index += 1;
      }
    } else if (token === '--specs-dir' || token.startsWith('--specs-dir=')) {
      const value = token === '--specs-dir' ? tokens[index + 1] : token.slice('--specs-dir='.length);
      if (value === undefined) {
        throw usage("missing value for '--specs-dir'");
      }
      specsDir = value;
      if (token === '--specs-dir') {
        index += 1;
      }
    } else if (token.startsWith('-') && token !== '-') {
      throw usage(`unknown flag '${token}'`);
    } else {
      positionals.push(token);
    }
  }
  return { positionals, specsDir, note, agent, human, reopen };
}

function findSpec(tree, specsDir, specName) {
  const found = discoverSpecs(tree, specsDir).specs
    .find((spec) => !spec.empty && (spec.name === specName || spec.dir === specName));
  if (found === undefined) {
    throw new CliError('E_SPEC_NOT_FOUND', `no specification matches '${specName}'`);
  }
  return found;
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function lastRoundNumber(reviewText) {
  const rounds = parseRounds(typeof reviewText === 'string' ? reviewText : '');
  return rounds.reduce((highest, round) => Math.max(highest, round.number), 0);
}

function appendRound(existing, block) {
  const text = typeof existing === 'string' ? existing : '';
  if (text.trim() === '') {
    return block;
  }
  return `${text.endsWith('\n') ? text : `${text}\n`}\n${block}`;
}

function oneLineNote(note) {
  const value = typeof note === 'string' ? note.trim() : '';
  if (value === '') {
    return null;
  }
  if (/\r?\n/.test(value)) {
    throw usage("'--note' names the reason on one line");
  }
  return value;
}

function humanRoundText(number, date, stageName, note) {
  return [
    `## Round ${number} \u2014 ${date} \u2014 human`,
    '',
    `- kind: human:${stageName}`,
    `- note: ${note}`,
    '',
    '**Verdict: APPROVED** \u00b7 0 blockers',
    '',
  ].join('\n');
}

function reopenRoundText(number, date, stageName, note) {
  return [
    `## Round ${number} \u2014 ${date} \u2014 human`,
    '',
    `- kind: reopen:${stageName}`,
    `- note: ${note}`,
    '',
    '**Verdict: CHANGES REQUESTED** \u00b7 0 blockers',
    '',
  ].join('\n');
}

function column(text, width) {
  const value = String(text);
  return value.length >= width ? `${value}  ` : value.padEnd(width);
}

function approvedDate(reviewText, stageName) {
  const rounds = parseRounds(typeof reviewText === 'string' ? reviewText : '')
    .filter((round) => round.kind === `human:${stageName}` && round.date !== null);
  if (rounds.length === 0) {
    return null;
  }
  return rounds[rounds.length - 1].date;
}

function modeLine(mode) {
  return mode === 'walk'
    ? 'human approval: every stage ("stages": "walk")'
    : 'human approval: requirements only (default)';
}

// Once every stage is in place the table names the lifecycle step instead of starting a walk that is
// already over: a closed or released specification is not "ready to start" again.
function lifecycleLine(slug, text) {
  const parsed = parseFrontmatter(typeof text === 'string' ? text : '');
  const status = parsed.ok && typeof parsed.fields.status === 'string' ? parsed.fields.status.trim() : '';
  if (status === 'in-progress') {
    return `in-progress: speclevel close ${slug}`;
  }
  if (status === 'done') {
    return `done: speclevel ship ${slug} --commit <sha>`;
  }
  if (status === 'shipped') {
    return `shipped: speclevel archive ${slug}`;
  }
  if (status === 'archived') {
    return 'archived: nothing further';
  }
  return null;
}

// The CLARIFY_OPEN findings of a specification: unanswered questions in `grill.md` always, plus a
// marker only in an artifact the clarify scope admits — an open stage's artifact, or one the author
// has touched. A template placeholder in a stage nobody has opened yet is silent, so clarify can be
// recorded before design, contracts and tasks are written.
function openClarify(spec, tree, { rootDir, specsDir, lane, text }) {
  const contracts = (Array.isArray(spec.files.contracts) ? spec.files.contracts : []).map((name) => {
    const file = `contracts/${name}`;
    let contractText = '';
    try {
      contractText = tree.read(`${spec.dir}/${file}`);
    } catch {
      contractText = '';
    }
    return { file, text: contractText };
  });
  const scoped = clarifyScope({
    lane,
    primaryText: text,
    files: spec.files,
    contracts,
    unit: spec.name,
    scaffold: (relative, slug) => {
      try {
        return substitute(templateText(rootDir, relative, specsDir), slug, new Date().toISOString().slice(0, 10));
      } catch {
        return null;
      }
    },
  });
  const findings = [
    ...checkGrill({ text: spec.files.grill }).filter((finding) => finding.code === 'CLARIFY_OPEN'),
    ...checkClarifyMarkers(scoped),
  ];
  findings.sort((left, right) => {
    if (left.file !== right.file) {
      return left.file < right.file ? -1 : 1;
    }
    return (left.line ?? 0) - (right.line ?? 0);
  });
  return findings;
}

function renderTable({ slug, lane, text, mode, reviewText, statusLine }) {
  const stages = stagesOf(lane);
  const rows = [];
  let nextStage = null;
  for (const name of stages) {
    const state = stageState(text, name);
    if (state === 'not started' && nextStage === null) {
      nextStage = name;
    }
  }
  for (const name of stages) {
    const state = stageState(text, name);
    const required = requiredLevel(name, mode);
    let detail;
    if (state === 'human') {
      const date = approvedDate(reviewText, name);
      detail = date === null ? 'approved' : `approved ${date}`;
    } else if (state === 'agent') {
      detail = meetsLevel(state, required)
        ? 'reviewed by the agent'
        : 'reviewed by the agent, awaiting the human';
    } else if (name === nextStage) {
      detail = `next: speclevel stage ${slug} ${name}`;
    } else {
      detail = `waiting for ${nextStage ?? name}`;
    }
    rows.push(
      `${column(name, 14)}${column(stateLabel(state), 13)}${column(descriptionOf(name), 44)}${detail}`,
    );
  }
  const lines = [statusLine, ...rows, modeLine(mode)];
  for (const name of stages) {
    const state = stageState(text, name);
    const required = requiredLevel(name, mode);
    if (state === 'agent' && !meetsLevel(state, required)) {
      lines.push(
        `awaiting human on ${name}: speclevel stage ${slug} ${name} --human --note "<why>"`
          + ` \u00b7 OR speclevel stage ${slug} ${name} --reopen --note "<why>"`,
      );
    }
  }
  const missing = firstIncomplete({ text, lane, mode });
  if (missing === null) {
    lines.push(lifecycleLine(slug, text) ?? `ready: speclevel start ${slug} --branch <branch>`);
  }
  return `${lines.join('\n')}\n`;
}

export async function run(name, argv, globals = {}) {
  const options = globals !== null && typeof globals === 'object' ? globals : {};
  const json = options.json === true;
  const out = typeof options.out === 'function' ? options.out : (text) => process.stdout.write(text);
  const rootDir = typeof options.dir === 'string' && options.dir !== '' ? options.dir : '.';

  const parsedArgs = parseArgs(argv);
  if (parsedArgs.positionals.length === 0) {
    throw usage('missing <spec>');
  }
  if (parsedArgs.positionals.length > 2) {
    throw usage(`unexpected argument '${parsedArgs.positionals[2]}'`);
  }
  const slug = parsedArgs.positionals[0];
  const stageName = parsedArgs.positionals[1];
  const actions = [parsedArgs.agent, parsedArgs.human, parsedArgs.reopen].filter(Boolean).length;
  if (actions > 1) {
    throw usage("'stage' takes one action: --agent, --human or --reopen");
  }
  if (stageName === undefined && actions > 0) {
    throw usage('the action needs a stage name');
  }

  const config = readConfig(rootDir);
  const projectRoot = path.resolve(rootDir);
  const specsDir = resolveSpecsDir({ flag: parsedArgs.specsDir, config });
  const tree = createTree(projectRoot);
  const spec = findSpec(tree, specsDir, slug);
  const lane = specLane({ files: spec.files });
  const primary = primaryArtifact(spec.files);
  const text = typeof primary.text === 'string' ? primary.text : '';
  const mode = stageMode(text, config.stages);
  const reviewText = typeof spec.files.review === 'string' ? spec.files.review : '';
  const stages = stagesOf(lane);
  const primaryPath = path.resolve(projectRoot, spec.dir, primary.file);
  const reviewPath = path.resolve(projectRoot, spec.dir, REVIEW_FILE);
  const statusLine = renderLine(specRow(spec, projectRoot));

  // Read-only forms: the table, or one stage's own line.
  if (actions === 0) {
    if (stageName === undefined) {
      out(json
        ? `${JSON.stringify({ event: 'result', command: 'stage', spec: slug, lane, mode, stages: stageStates(text, lane) })}\n`
        : renderTable({ slug, lane, text, mode, reviewText, statusLine }));
      return EXIT_OK;
    }
    if (!stages.includes(stageName)) {
      throw usage(`unknown stage '${stageName}' for the ${lane} lane; expected ${stages.join(', ')}`);
    }
    const state = stageState(text, stageName);
    const required = requiredLevel(stageName, mode);
    const line = `stage ${stageName} \u00b7 ${stateLabel(state)} \u00b7 ${descriptionOf(stageName)}`
      + ` \u00b7 check: speclevel check --stage ${stageName} ${slug}`;
    out(json
      ? `${JSON.stringify({ event: 'result', command: 'stage', spec: slug, stage: stageName, state, required, mode })}\n`
      : `${line}\n${statusLine}\n`);
    return EXIT_OK;
  }

  if (!stages.includes(stageName)) {
    throw usage(`unknown stage '${stageName}' for the ${lane} lane; expected ${stages.join(', ')}`);
  }
  const index = stages.indexOf(stageName);
  const state = stageState(text, stageName);
  const required = requiredLevel(stageName, mode);

  if (parsedArgs.agent) {
    if (state === 'human') {
      throw refusal(
        'E_STAGE_DONE',
        `stage ${stageName} is already approved by the human; nothing to do`,
        `speclevel stage ${slug}`,
      );
    }
    // Only stages before this one block it.
    const before = stages.slice(0, index);
    for (const name of before) {
      const earlierState = stageState(text, name);
      const earlierRequired = requiredLevel(name, mode);
      if (!meetsLevel(earlierState, earlierRequired)) {
        const fix = earlierState === 'agent' && earlierRequired === 'human'
          ? `speclevel stage ${slug} ${name} --human --note "<why>"`
          : `speclevel stage ${slug} ${name} --agent`;
        throw refusal(
          'E_STAGE_ORDER',
          `stage ${stageName} cannot be recorded before stage ${name} reaches ${earlierRequired}`
            + ` (it is ${stateLabel(earlierState)})`,
          fix,
        );
      }
    }
    if (stageName === 'clarify') {
      const open = openClarify(spec, tree, { rootDir, specsDir, lane, text });
      if (open.length > 0) {
        const first = open[0];
        const fix = open.some((finding) => finding.file === 'grill.md')
          ? `speclevel add ${slug} question`
          : `${first.file}:${first.line}`;
        throw refusal(
          'E_CLARIFY_OPEN',
          `stage clarify: ${open.length} CLARIFY_OPEN finding(s) remain, starting with`
            + ` ${first.file}:${first.line ?? '-'}: ${first.message}`,
          fix,
        );
      }
    }
    const artifact = artifactOfStage(lane, stageName);
    const data = projectDataFor(rootDir, tree);
    const { report } = checkTree({
      rootDir,
      specsDir,
      options: {
        tree,
        artifact,
        all: true,
        target: spec.dir,
        specPathOf: (dir) => path.resolve(rootDir, dir),
        lanes: data.lanes,
        profiles: data.profiles,
        bundledLanes: data.bundledLanes,
        defaultWorkflow: data.defaultWorkflow,
        stages: data.stages,
        clarifyScope: clarifyScopeFor(rootDir, specsDir),
      },
    });
    const critical = report.checked
      .flatMap((entry) => entry.findings)
      .concat(report.global)
      .filter((finding) => finding.severity === 'critical');
    if (critical.length > 0) {
      const first = critical[0];
      const where = first.line === null || first.line === undefined
        ? String(first.file)
        : `${first.file}:${first.line}`;
      throw refusal(
        'E_STAGE_CHECK',
        `stage ${stageName}: check --stage ${stageName} reports a critical finding: `
          + `${where} ${first.code}: ${first.message}`,
        `speclevel check --stage ${stageName} ${slug}`,
      );
    }
    writeAtomic(primaryPath, setFields(text, { [`stage-${stageName}`]: 'agent', updated: today() }));
    const nextIndex = index + 1;
    const next = nextIndex < stages.length ? stages[nextIndex] : null;
    const line = next === null
      ? `stage ${stageName} \u00b7 recorded agent review \u00b7 ready: speclevel start ${slug} --branch <branch>`
      : required === 'human' && state !== 'human'
        ? `stage ${stageName} \u00b7 recorded agent review \u00b7 awaiting the human:`
          + ` speclevel stage ${slug} ${stageName} --human --note "<why>"`
        : `stage ${stageName} \u00b7 recorded agent review \u00b7 next: speclevel stage ${slug} ${next} --agent`;
    out(json
      ? `${JSON.stringify({ event: 'result', command: 'stage', spec: slug, stage: stageName, state: 'agent' })}\n`
      : `${line}\n${statusLine}\n`);
    return EXIT_OK;
  }

  if (parsedArgs.human) {
    const note = oneLineNote(parsedArgs.note);
    if (note === null) {
      throw refusal(
        'E_STAGE_NOTE',
        `stage ${stageName} --human needs --note "<why>": an approval without a reason is a rubber stamp`,
        `speclevel stage ${slug} ${stageName} --human --note "<why>"`,
      );
    }
    if (state === 'human') {
      throw refusal(
        'E_STAGE_DONE',
        `stage ${stageName} is already approved by the human; nothing to do`,
        `speclevel stage ${slug}`,
      );
    }
    const directHuman = lane === 'light' && stageName === 'requirements' && state === 'not started';
    if (state !== 'agent' && !directHuman) {
      throw refusal(
        'E_STAGE_NOT_REVIEWED',
        `stage ${stageName} is ${stateLabel(state)}, not agent; the agent records its review first`,
        `speclevel stage ${slug} ${stageName} --agent`,
      );
    }
    const date = today();
    const written = setFields(text, { [`stage-${stageName}`]: 'human', updated: date });
    writeAtomic(primaryPath, written);
    const number = lastRoundNumber(reviewText) + 1;
    const block = humanRoundText(number, date, stageName, note);
    writeAtomic(reviewPath, appendRound(reviewText, block));
    const missing = firstIncomplete({ text: written, lane, mode });
    const next = missing === null ? null : missing.name;
    const line = next === null
      ? `stage ${stageName} \u00b7 approved by the human \u00b7 the specification is ready to start:`
        + ` speclevel start ${slug} --branch <branch>`
      : `stage ${stageName} \u00b7 approved by the human \u00b7 next: speclevel stage ${slug} ${next}`;
    out(json
      ? `${JSON.stringify({ event: 'result', command: 'stage', spec: slug, stage: stageName, state: 'human', next })}\n`
      : `${line}\n${statusLine}\n`);
    return EXIT_OK;
  }

  // `--reopen`
  const note = oneLineNote(parsedArgs.note);
  if (note === null) {
    throw refusal(
      'E_STAGE_NOTE',
      `stage ${stageName} --reopen needs --note "<why>"`,
      `speclevel stage ${slug} ${stageName} --reopen --note "<why>"`,
    );
  }
  const reset = stages.slice(index).map((name) => `stage-${name}`);
  // Reopening an already-approved specification clears the approval as well: the edited text is no
  // longer the text that was approved, so the status returns to `grilled` and every approval field
  // (including the bound `spec_digest`) is removed; the caller re-approves after re-authoring.
  const parsedPrimary = parseFrontmatter(text);
  const currentStatus = parsedPrimary.ok && typeof parsedPrimary.fields.status === 'string'
    ? parsedPrimary.fields.status.trim()
    : null;
  const clearsApproval = currentStatus === 'approved' || currentStatus === 'in-progress';
  const remove = [...reset];
  if (clearsApproval) {
    remove.push(
      'verdict', 'reviewed', 'reviewer', 'blockers', 'scope', 'agreed_by', 'agreed_at', 'spec_digest',
    );
  }
  let written = removeFields(text, remove);
  if (clearsApproval) {
    written = setFields(written, { status: 'grilled' });
  }
  writeAtomic(primaryPath, written);
  const date = today();
  const number = lastRoundNumber(reviewText) + 1;
  const block = reopenRoundText(number, date, stageName, note);
  writeAtomic(reviewPath, appendRound(reviewText, block));
  const again = stages.slice(index).join(', ');
  const line = `stage ${stageName} \u00b7 reopened \u00b7 re-author: ${again}`
    + ` \u00b7 next: speclevel stage ${slug} ${stageName} --agent`;
  out(json
    ? `${JSON.stringify({ event: 'result', command: 'stage', spec: slug, stage: stageName, state: 'not started', reset: stages.slice(index) })}\n`
    : `${line}\n${statusLine}\n`);
  return EXIT_OK;
}
