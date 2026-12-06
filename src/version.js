// The package semver, read from the manifest next to this module so the working directory
// never matters. The read is lazy: `--help` must not touch the filesystem.

import { readFileSync } from 'node:fs';

const MANIFEST_URL = new URL('../package.json', import.meta.url);

let cached;

export function version() {
  if (cached === undefined) {
    cached = JSON.parse(readFileSync(MANIFEST_URL, 'utf8')).version;
  }
  return cached;
}
