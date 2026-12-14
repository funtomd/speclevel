// Encoding guard: a specification artifact carrying the replacement character or one of the common
// UTF-8-read-as-CP1251/CP866 sequences is mojibake, and a reader cannot trust the bytes of the
// text it holds. Pure: artifact texts in, findings out.

import { makeFinding } from '../findings.js';

// Each entry is a sequence (by code point) that UTF-8 text turns into when read with the wrong
// legacy code page: U+FFFD, the CP1251 reads of the em dash and the curly quote, and the Latin-1
// reads of Cyrillic bytes. "No false positives on English text" is why every entry is a multi-byte
// sequence or the replacement character, except the single U+00D1 lead byte the CJK-style mojibake
// leaves and which English prose does not carry.
export const MOJIBAKE_SEQUENCES = Object.freeze([
  { label: 'U+FFFD replacement character', value: '\uFFFD' },
  { label: 'UTF-8 em dash read as CP1251', value: '\u0432\u0402"' },
  { label: 'UTF-8 curly quote read as CP1251', value: '\u0432\u0402\u201D' },
  { label: 'UTF-8 Cyrillic read as Latin-1', value: '\u00D0\u00B0' },
  { label: 'UTF-8 Cyrillic lead byte read as Latin-1', value: '\u00D1' },
]);

export function checkMojibake({ artifacts = [] } = {}) {
  const findings = [];
  for (const entry of Array.isArray(artifacts) ? artifacts : []) {
    if (entry === null || typeof entry !== 'object' || typeof entry.text !== 'string') {
      continue;
    }
    const lines = entry.text.split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
      const hit = MOJIBAKE_SEQUENCES.find((sequence) => lines[index].includes(sequence.value));
      if (hit === undefined) {
        continue;
      }
      const line = index + 1;
      findings.push(makeFinding(
        'ENCODING_MOJIBAKE',
        entry.file,
        line,
        `${entry.file}:${line} carries mojibake (${hit.label})`,
      ));
    }
  }
  return findings;
}
