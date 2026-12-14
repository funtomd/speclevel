// The template set `new`, `baseline` and the clarify scope read: the project's copy under
// `<specs>/_template/` wins file by file, and the bundled set is the fallback, never a merge.

import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readText } from './fs-utils.js';

export const BUNDLED_TEMPLATES = fileURLToPath(new URL('../assets/templates/', import.meta.url));

// One pass over the original text. A token the replacer writes back is never rescanned, which
// is what keeps the substitution single-pass.
const TOKEN = /\{\{(name|date)\}\}/g;

// The project copy wins file by file; the bundled set is the fallback, never a merge. The project
// copy lives under the configured root, so a project that named `specs-v2` keeps its templates there.
export function templateText(projectRoot, relative, specsDir = 'specs') {
  const projectFile = path.join(projectRoot, specsDir, '_template', relative);
  const source = existsSync(projectFile) ? projectFile : path.join(BUNDLED_TEMPLATES, relative);
  return readText(source);
}

export function substitute(text, slug, date) {
  return text.replace(TOKEN, (token, name) => (name === 'name' ? slug : date));
}
