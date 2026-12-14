// The single source of configuration. `.speclevel/config.json` is optional; when
// it is absent the defaults apply, and a malformed file is an E_CONFIG fault, never
// a bare Error.

import path from 'node:path';

import { CliError, EXIT_ERROR } from './exit.js';
import { readText } from './fs-utils.js';

export const CONFIG_VERSION = 1;

export const CONFIG_DEFAULTS = Object.freeze({
  version: 1,
  specsDir: 'specs',
  agents: ['opencode'],
  // The two optional names have no default of their own: when they are absent they
  // stay out of the returned object, so "not configured" is not "configured as default".
  profile: undefined,
  defaultWorkflow: undefined,
});

const CONFIG_PATH = ['.speclevel', 'config.json'];

// A profile or lane name: a lowercase lead, then lowercase letters, digits and dashes.
const NAME_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;

function configError(description) {
  return new CliError('E_CONFIG', description, EXIT_ERROR);
}

// A fresh copy of the defaults, so a caller can never mutate the frozen source.
function defaultConfig() {
  return { version: CONFIG_VERSION, specsDir: CONFIG_DEFAULTS.specsDir, agents: [...CONFIG_DEFAULTS.agents] };
}

function validate(body, file) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw configError(`${file} must contain a JSON object`);
  }
  if (body.version !== CONFIG_VERSION) {
    throw configError(`${file} must declare version ${CONFIG_VERSION}`);
  }

  const specsDir = body.specsDir === undefined ? CONFIG_DEFAULTS.specsDir : body.specsDir;
  if (typeof specsDir !== 'string') {
    throw configError(`${file} declares a non-string specsDir`);
  }
  if (specsDir.includes('..') || specsDir.startsWith('/') || specsDir.startsWith('\\')) {
    throw configError(`${file} declares a specsDir that escapes the project root`);
  }

  let agents;
  if (body.agents === undefined) {
    agents = [...CONFIG_DEFAULTS.agents];
  } else if (Array.isArray(body.agents) && body.agents.every((agent) => typeof agent === 'string')) {
    agents = [...body.agents];
  } else {
    throw configError(`${file} declares an agents value that is not an array of strings`);
  }

  const config = { version: CONFIG_VERSION, specsDir, agents };
  for (const key of ['profile', 'defaultWorkflow']) {
    if (body[key] === undefined) {
      continue;
    }
    if (typeof body[key] !== 'string' || !NAME_PATTERN.test(body[key])) {
      throw configError(`${file} declares a ${key} that is not a valid name`);
    }
    config[key] = body[key];
  }
  // The stage gate: `light` (the default, requirements only) or `walk` (every stage).
  if (body.stages !== undefined) {
    if (body.stages !== 'light' && body.stages !== 'walk') {
      throw configError(`${file} declares a stages value that is neither "light" nor "walk"`);
    }
    config.stages = body.stages;
  }
  return config;
}

// Read `<rootDir>/.speclevel/config.json`, falling back to the defaults when the
// file does not exist. Every disk failure routes through fs-utils, so this module
// never imports node:fs.
export function readConfig(rootDir) {
  const root = rootDir === undefined || rootDir === null || rootDir === '' ? '.' : String(rootDir);
  const file = path.join(root, ...CONFIG_PATH);

  let text;
  try {
    text = readText(file);
  } catch (error) {
    if (error instanceof CliError && error.code === 'E_IO' && error.cause?.code === 'ENOENT') {
      return defaultConfig();
    }
    throw error;
  }

  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw configError(`${file} is not valid JSON`);
  }
  return validate(body, file);
}

// The specs directory in force: the flag wins, then the config, then the default.
// An empty string counts as absent at either level.
export function resolveSpecsDir(flags = {}) {
  const { flag, config } = flags ?? {};
  if (typeof flag === 'string' && flag !== '') {
    return flag;
  }
  if (config && typeof config.specsDir === 'string' && config.specsDir !== '') {
    return config.specsDir;
  }
  return CONFIG_DEFAULTS.specsDir;
}
