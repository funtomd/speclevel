// `resolve` turns free text into one verb — or one question (Requirements 2.1-2.6).
//
// The mapping is data, not code: `src/verbs/phrases.json` holds one row per intent family to
// one verb, and this module carries no pattern and no second verb list. The row also carries the
// two facts a resolution needs beyond the verb — the lane its verb implies and whether that verb
// takes a slug — so the lane is read from the row rather than guessed from the text.
//
// The rules are the contract's, and they are mechanical on purpose (contracts/cli.md, "Free
// text, resolved through a closed table"):
//
//   * the text is normalised by lower-casing it, collapsing whitespace runs into one space and
//     replacing punctuation with a space; a stored phrase matches only as a whole phrase, so the
//     characters on both sides of the occurrence are spaces or the ends of the text;
//   * a matched phrase's length is its character count after normalisation, and the longest match
//     wins; when two rows match with phrases of equal length the result is the question, never the
//     first row of the file;
//   * a text that matches no row is read by the keyword rule the same file holds (`keywords`), which
//     maps the first intent word it finds to one verb and says which word matched; the rows are
//     checked in the file's order, so a text carrying two intents takes the earlier row, and the
//     defect row sits first so a defect is never read as a feature;
//   * a text carrying no intent word is a feature request unless a defect word named it above: it
//     resolves to `new` with a slug built from its object, and a text made only of filler words -
//     the articles, `to`, `every`, `each`, `becomes` - names no object and keeps the verb list with
//     one question rather than inventing a slug.
//
// The command writes nothing and creates nothing. A lane whose verb acts on a named specification
// is read from that specification's own kind, the same fact the `lane` verb reads, through
// `specLane`; when no such specification exists the lane is null and the printed line simply omits
// it. The resolution never takes a `--slug` past its own pattern and never invents one.

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { discoverSpecs } from '../checker/discover.js';
import { specLane } from '../checker/index.js';
import { readConfig, resolveSpecsDir } from '../config.js';
import { CliError, EXIT_OK } from '../exit.js';
import { createTree } from '../tree.js';
import { verbCommands } from '../verbs.js';
import { NAME_PATTERN } from './new.js';

const PHRASES_URL = new URL('../verbs/phrases.json', import.meta.url);

// The healing words of the slug derivation: a word in this set never reaches a derived slug. The
// contract names the articles and the filler beside them - `every`, `each` and `becomes` name no
// object on their own, so a request keeps its verb and its object and nothing else.
// Russian filler and intent words are listed with the same English ones, in Unicode escapes so the
// source stays ASCII: prepositions, conjunctions, politeness and the words that name the act
// (request, have to, put, spec) without naming the object.
const STOP_WORDS = new Set([
  'a', 'an', 'the', 'this', 'that', 'it', 'for', 'from', 'our', 'and', 'to', 'of', 'in', 'on',
  'please', 'let', 'us', 'every', 'each', 'becomes',
  '\u043d\u0430\u043c', '\u043c\u043d\u0435', '\u043d\u0443\u0436\u043d\u043e', '\u043d\u0430\u0434\u043e',
  '\u0441\u0442\u0430\u0432\u0438\u0442\u044c', '\u043f\u043e\u0441\u0442\u0430\u0432\u0438\u0442\u044c',
  '\u0441\u043f\u0435\u043a\u0443', '\u0441\u043f\u0435\u043a\u0430', '\u0441\u043f\u0435\u043a\u0438',
  '\u0441\u043f\u0435\u043a', '\u043d\u0430', '\u043f\u0440\u043e', '\u0434\u043b\u044f',
  '\u044d\u0442\u043e', '\u043f\u043e\u0436\u0430\u043b\u0443\u0439\u0441\u0442\u0430',
  '\u0434\u0430\u0432\u0430\u0439', '\u0441\u0434\u0435\u043b\u0430\u0439', '\u0441\u0434\u0435\u043b\u0430\u0442\u044c',
  '\u0432', '\u0441', '\u043f\u043e', '\u043a', '\u0443', '\u0438', '\u043d\u0435',
  '\u043e\u0442', '\u0434\u043e', '\u0438\u0437', '\u0437\u0430', '\u043e', '\u043e\u0431',
]);

// A slug is cut to four words and to this many characters, both stated by the contract.
const SLUG_WORDS = 4;
const SLUG_MAX = 63;

let cachedPhrases;

function usage(description) {
  return new CliError('E_USAGE', description);
}

// The phrase table, read once from the shipped file and cached, the way `src/verbs.js` reads the
// verb table.
export function phraseTable() {
  if (cachedPhrases === undefined) {
    cachedPhrases = JSON.parse(readFileSync(PHRASES_URL, 'utf8'));
  }
  return cachedPhrases;
}

// The rows of the phrase table, in the file's order.
export function phraseFamilies(table = phraseTable()) {
  return Array.isArray(table?.families) ? table.families : [];
}

// The keyword rows, in the file's order: the rule that reads a text no stored phrase carries. Each
// row names one verb and the words that stand for it, checked in this order so a text with two
// intents takes the earlier row.
export function keywordRows(table = phraseTable()) {
  return Array.isArray(table?.keywords) ? table.keywords : [];
}

// The normal form of a text or a stored phrase: lower-cased, punctuation turned into a space, every
// whitespace run collapsed into one space and the ends trimmed. Nothing else is folded - the
// contract names no secondary-fold rule, so a letter is left exactly as it was written.
export function normalise(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// The longest phrase of each family that occurs whole in the normalised text. A phrase occurs whole
// only when it is delimited by spaces (or the ends), which wrapping the text in spaces makes a plain
// substring test; a substring that cuts a word therefore never matches.
function bestHits(normalisedText, families) {
  const padded = ` ${normalisedText} `;
  const hits = [];
  for (const family of families) {
    let best = null;
    for (const raw of Array.isArray(family?.phrases) ? family.phrases : []) {
      const phrase = normalise(raw);
      if (phrase === '' || !padded.includes(` ${phrase} `)) {
        continue;
      }
      if (best === null || phrase.length > best.length) {
        best = phrase;
      }
    }
    if (best !== null) {
      hits.push({ family, phrase: best, length: best.length });
    }
  }
  return hits;
}

// The first keyword row that occurs whole in the normalised text, or null. Rows are checked in the
// file's order and a row's words in their own, so the answer is the earliest intent the text carries,
// not the longest word: a text carrying both a defect and a feature is a defect.
export function keywordHit(normalisedText, rows) {
  const padded = ` ${normalisedText} `;
  for (const row of Array.isArray(rows) ? rows : []) {
    for (const raw of Array.isArray(row?.words) ? row.words : []) {
      const word = normalise(raw);
      if (word !== '' && padded.includes(` ${word} `)) {
        return { verb: String(row.verb), word, words: row.words };
      }
    }
  }
  return null;
}

// The slug the contract's derivation produces from a text: its words, without the healing words,
// lower-cased, joined by hyphens, cut to four words and to sixty-three characters, and with a
// trailing hyphen trimmed. An empty derivation is null — "name a slug" rather than an invented one.
export function deriveSlug(text) {
  const words = normalise(text)
    .split(' ')
    .filter((word) => word !== '' && !STOP_WORDS.has(word))
    .slice(0, SLUG_WORDS);
  if (words.length === 0) {
    return null;
  }
  const slug = words.join('-').slice(0, SLUG_MAX).replace(/-+$/, '');
  return slug === '' ? null : slug;
}

// The slug of a request: the words that name its object, without the words that named the intent
// (`fix the broken undo` is the `fix` verb and the `undo` object), without the healing words and
// without a leading gerund, because "Removing a task" is a request about the task. A text made only
// of its own intent words falls back to the plain derivation, so `fix the bug` still names a slug the
// verb can be run with.
export function deriveSubjectSlug(text, words) {
  const intent = new Set(
    (Array.isArray(words) ? words : [])
      .flatMap((word) => normalise(word).split(' '))
      .filter((word) => word !== ''),
  );
  const kept = normalise(text)
    .split(' ')
    .filter((word) => word !== '' && !STOP_WORDS.has(word) && !intent.has(word));
  const object = kept.length > 1 && kept[0].endsWith('ing') && kept[0].length > 4
    ? kept.slice(1)
    : kept;
  const chosen = object.slice(0, SLUG_WORDS);
  if (chosen.length === 0) {
    return deriveSlug(text);
  }
  const slug = chosen.join('-').slice(0, SLUG_MAX).replace(/-+$/, '');
  return slug === '' ? deriveSlug(text) : slug;
}

// The lane a verb's row implies. `heavy` and `light` are fixed by the row; `named` is the kind of
// the specification a resolved slug names, read through `laneOf`, and null when none exists; a row
// with no lane (or a slug-less verb) prints no lane.
function resolveLane(family, slug, laneOf) {
  if (family.lane === 'heavy') {
    return 'heavy';
  }
  if (family.lane === 'light') {
    return 'light';
  }
  if (family.lane !== 'named' || slug === null || typeof laneOf !== 'function') {
    return null;
  }
  const kind = laneOf(slug);
  return kind === 'light' || kind === 'heavy' ? kind : null;
}

// The three printed forms and no fourth: verb and slug and lane; verb and slug; the bare verb.
// "null" never appears in a line.
export function makeLine(verb, slug, lane) {
  if (verb === null) {
    return null;
  }
  if (slug !== null && lane !== null) {
    return `${verb} ${slug}, ${lane} lane`;
  }
  if (slug !== null) {
    return `${verb} ${slug}`;
  }
  return verb;
}

// The resolution itself: free text and the options in, the payload out. Pure apart from `laneOf`,
// which is the one caller-supplied tree fact; a caller that passes nothing gets a null lane, which
// is what a text without a named specification resolves to anyway.
export function resolveText(rawText, options = {}) {
  const settings = options !== null && typeof options === 'object' ? options : {};
  const text = String(rawText ?? '');
  const families = Array.isArray(settings.families) ? settings.families : phraseFamilies();
  const normalisedText = normalise(text);

  const hits = bestHits(normalisedText, families);
  if (hits.length === 0) {
    // No stored phrase carries the text, so the keyword rule reads it: the verb it names, the slug
    // the request's object derives, and one line saying which word matched. A text carrying no intent
    // word is still a request: the defect row above catches a defect, and everything else is a `new`
    // feature. A text whose every word is filler names no object, so it keeps today's answer.
    const rows = Array.isArray(settings.keywords) ? settings.keywords : keywordRows();
    const hit = keywordHit(normalisedText, rows);
    const given = typeof settings.slug === 'string' && NAME_PATTERN.test(settings.slug)
      ? settings.slug
      : null;
    if (hit === null) {
      const slug = given ?? deriveSubjectSlug(text, []);
      if (slug === null) {
        const verbs = verbCommands();
        return {
          verb: null,
          slug: null,
          lane: null,
          line: null,
          matched: null,
          inferred: true,
          question: `no verb matches "${text}"; name one of: ${verbs.join(', ')}`,
          verbs,
          note: null,
        };
      }
      return {
        verb: 'new',
        slug,
        // A keyword row names a verb, not a lane: the lane is read from the specification the verb
        // acts on, which this rule does not know yet.
        lane: null,
        line: makeLine('new', slug, null),
        matched: null,
        inferred: true,
        question: null,
        verbs: [],
        note: 'no stored phrase matched; no defect word, so new',
      };
    }
    const slug = given ?? deriveSubjectSlug(text, hit.words);
    const question = slug === null
      ? `"${text}" resolves to ${hit.verb}, but no slug could be derived; name a slug`
      : null;
    return {
      verb: hit.verb,
      slug,
      // A keyword row names a verb, not a lane: only a phrase family carries one, and the lane is
      // read from the specification the verb acts on, which this rule does not know yet.
      lane: null,
      line: makeLine(hit.verb, slug, null),
      matched: hit.word,
      inferred: true,
      question,
      verbs: [],
      note: `no stored phrase matched; the keyword "${hit.word}" picked ${hit.verb}`,
    };
  }

  const longest = Math.max(...hits.map((hit) => hit.length));
  const winners = hits.filter((hit) => hit.length === longest);
  const verbs = [...new Set(winners.map((hit) => hit.family.verb))];
  if (verbs.length > 1) {
    return {
      verb: null,
      slug: null,
      lane: null,
      line: null,
      matched: null,
      inferred: true,
      question: `"${text}" matches more than one verb (${verbs.join(', ')}); name the verb you meant`,
      verbs: [],
      note: null,
    };
  }

  const family = winners[0].family;
  const verb = family.verb;
  const matched = winners[0].phrase;

  let slug = null;
  let question = null;
  if (family.slug === true) {
    const given = typeof settings.slug === 'string' ? settings.slug : null;
    if (given !== null && NAME_PATTERN.test(given)) {
      slug = given;
    } else {
      slug = deriveSlug(text);
      if (slug === null) {
        question = `"${text}" resolves to ${verb}, but no slug could be derived; name a slug`;
      }
    }
  }

  const lane = question === null ? resolveLane(family, slug, settings.laneOf) : null;
  return {
    verb,
    slug,
    lane,
    line: makeLine(verb, slug, lane),
    matched,
    inferred: true,
    question,
    verbs: [],
    note: null,
  };
}

// The positional free text plus this command's own two flags; `--json` and `--dir` are lifted by
// the command boundary. The text is every positional word joined back with one space, so an
// unquoted request resolves the same as a quoted one.
function parseArgs(argv) {
  const positionals = [];
  let slug;
  let specsDir;
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--json') {
      continue;
    }
    if (token === '--slug' || token === '--specs-dir') {
      const value = argv[index + 1];
      if (value === undefined) {
        throw usage(`missing value for '${token}'`);
      }
      if (token === '--slug') slug = value;
      else specsDir = value;
      index += 1;
    } else if (token.startsWith('--slug=')) {
      slug = token.slice('--slug='.length);
    } else if (token.startsWith('--specs-dir=')) {
      specsDir = token.slice('--specs-dir='.length);
    } else if (token.startsWith('-') && token !== '-') {
      throw usage(`unknown flag '${token}'`);
    } else {
      positionals.push(token);
    }
  }
  return { positionals, slug, specsDir };
}

// The kind of the specification a slug names, or null when no such specification exists. A missing
// specification root is not a fault here: the text still resolves, only without a lane.
function namedLane(projectRoot, specsRoot, slug) {
  try {
    if (!existsSync(path.resolve(projectRoot, specsRoot))) {
      return null;
    }
    const { specs } = discoverSpecs(createTree(projectRoot), specsRoot);
    const match = specs.find((spec) => spec.name === slug);
    if (match === undefined) {
      return null;
    }
    return specLane({ files: match.files });
  } catch {
    return null;
  }
}

// The text form: the one line when the resolution is clean, the verb list and its question when no
// row matched, the line and the question when a verb matched but its slug did not. A resolution the
// keyword rule made carries its own note under the line, so the inference is visible instead of
// silent.
function renderText(resolution) {
  if (resolution.question === null) {
    const note = typeof resolution.note === 'string' ? `${resolution.note}\n` : '';
    return `${resolution.line}\n${note}`;
  }
  if (resolution.verb === null) {
    const lines = ['speclevel <verb> <argument>', `  ${verbCommands().join('  ')}`, '', resolution.question];
    return `${lines.join('\n')}\n`;
  }
  return `${resolution.line}\n${resolution.question}\n`;
}

export async function run(name, argv, globals = {}) {
  const options = globals !== null && typeof globals === 'object' ? globals : {};
  const { positionals, slug, specsDir } = parseArgs(Array.isArray(argv) ? argv : []);
  if (positionals.length === 0) {
    throw usage('missing <text>');
  }
  const text = positionals.join(' ');

  const dir = typeof options.dir === 'string' && options.dir !== '' ? options.dir : '.';
  const json = options.json === true;

  const config = readConfig(dir);
  const projectRoot = path.resolve(dir);
  const specsRoot = resolveSpecsDir({ flag: specsDir, config });
  const laneOf = (candidate) => namedLane(projectRoot, specsRoot, candidate);

  const resolution = resolveText(text, { slug, laneOf });
  const payload = { event: 'result', command: 'resolve', text, ...resolution };

  if (json) {
    process.stdout.write(`${JSON.stringify(payload)}\n`);
  } else {
    process.stdout.write(renderText(resolution));
  }
  return EXIT_OK;
}
