// Shared predicates of the two text rules that meet on one paragraph: the counted set
// (`SET_UNVALUED`, prose.js) and the frozen claim (`CLAIM_UNBOUND`, normform.js). A paragraph that
// states a closed set and carries no binding is judged once, naming both requirements, so the two
// checkers read the same shapes instead of one reporting what the other reported a pass later.

// The two frozen lists of specs/set-unvalued/contracts/sets.md, "The counted set", in the order the
// contract's table writes them.
export const COUNT_WORDS = Object.freeze([
  'one', 'two', 'three', 'four', 'five', 'six',
  'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
]);

export const SET_NOUNS = Object.freeze([
  'values', 'names', 'kinds', 'codes', 'verbs', 'fields',
  'keys', 'types', 'modes', 'states', 'markers', 'severities',
]);

// Shape 1, "the frozen claim", at either case.
export const CLAIM_WORDS = Object.freeze([
  'frozen', 'closed set', 'the set of', 'exactly', 'all of',
]);

const SET_ADJECTIVES = Object.freeze(['frozen', 'closed', 'fixed', 'built-in']);
const NUMERAL = '\\d{1,2}';
const COUNTED_SET = new RegExp(
  `(\\b(?:${NUMERAL}|${COUNT_WORDS.join('|')}))`
  + `(?:(?:\\s+(?:${SET_ADJECTIVES.join('|')}))?\\s+(${SET_NOUNS.join('|')}))\\b`,
  'gi',
);
const BACKTICKED = /`([^`\n]*)`/g;
const BACKTICKED_TOKEN = /`[^`\n]+`/g;
// A declaration of any form: `(check: ...)` or `(bound: ...)` carrying a path or a test name.
export const DECLARES = /\((?:check|bound):\s*[^<\s]/;

const COUNT_VALUE = new Map(COUNT_WORDS.map((word, index) => [word, index + 1]));

function countValueOf(word) {
  const normalized = word.toLowerCase();
  return COUNT_VALUE.get(normalized) ?? Number.parseInt(normalized, 10);
}

function asText(value) {
  return value === null || value === undefined ? '' : String(value);
}

function escape(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function setUnvaluedMessage(count, noun) {
  return `a count of ${count} \`${noun}\` names no values; write them as backticked values in this paragraph, or name the array that owns the set`;
}

export function combinedSetClaimMessage(count, noun) {
  return `a count of ${count} \`${noun}\` names no values and the paragraph states a closed set with no binding; `
    + 'write the values as backticked values in this paragraph and write (check: <test path>) or (bound: <path>) beside it, or drop the enumeration';
}

// The first counted set of a paragraph text, with its character index, or null.
export function findCountedSet(text) {
  const source = asText(text);
  COUNTED_SET.lastIndex = 0;
  const match = COUNTED_SET.exec(source);
  if (match === null) {
    return null;
  }
  return {
    count: match[1],
    noun: match[2],
    index: match.index,
    value: countValueOf(match[1]),
  };
}

// The counted set of a paragraph that names fewer backticked values than it counts, or null.
export function countedSetUnvalued(text) {
  const counted = findCountedSet(text);
  if (counted === null) {
    return null;
  }
  const source = asText(text);
  const tokens = source.match(BACKTICKED_TOKEN);
  if (tokens !== null && tokens.length >= counted.value) {
    return null;
  }
  return counted;
}

export function carriesClaimWord(text) {
  const lower = asText(text).toLowerCase();
  return CLAIM_WORDS.some((word) => new RegExp(`\\b${escape(word)}\\b`).test(lower));
}

export function valueRunsOf(text) {
  const source = asText(text);
  const tokens = [];
  BACKTICKED.lastIndex = 0;
  let match;
  while ((match = BACKTICKED.exec(source)) !== null) {
    if (match[1].trim() === '') {
      continue;
    }
    tokens.push({ start: match.index, end: match.index + match[0].length });
  }

  const runs = [];
  let run = [];
  for (const token of tokens) {
    if (run.length > 0) {
      const gap = source.slice(run[run.length - 1].end, token.start);
      if (!/^[\s,]*(?:and[\s,]*)?$/.test(gap)) {
        runs.push(run);
        run = [];
      }
    }
    run.push(token);
  }
  if (run.length > 0) {
    runs.push(run);
  }
  return runs;
}

// True when the paragraph states a closed set and carries no test or module binding.
export function claimsClosedSetUnbound(text) {
  return carriesClaimWord(text) && !DECLARES.test(asText(text));
}
