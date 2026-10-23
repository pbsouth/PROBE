#!/usr/bin/env node
/**
 * Survey validator. The test suite runs it against the real data on every
 * `npm run test`; run it alone with `npm run validate:surveys` for a report.
 *
 * The matching functions are passed in rather than imported, so this file
 * stays plain JavaScript and the rules it checks are the game's own.
 */
import { fileURLToPath } from 'node:url';

const QUESTION_MAX = 44;
const QUALIFIER_MAX = 39;
const PRINTABLE_ASCII = /^[\x20-\x7E]+$/;

/**
 * @param {object} input
 * @param {readonly any[]} input.surveys
 * @param {Record<string, readonly { name: string, aliases?: readonly string[] }[]>} input.lexicon
 * @param {(text: string, noise?: readonly string[]) => string} input.normalise
 * @param {(a: string, b: string, max?: number) => number} input.editDistance
 * @param {(length: number) => number} input.allowance
 * @param {(text: string, survey: any, lexicon: any) => any} input.matchGuess
 * @returns {string[]} one line per problem; empty when everything passes
 */
export function validateSurveys({ surveys, lexicon, normalise, editDistance, allowance, matchGuess }) {
  const problems = [];
  const ids = new Set();
  /** normalised item name -> category, across every survey */
  const categoryOf = new Map();

  for (const survey of surveys) {
    const where = `survey ${survey.id} (${survey.question})`;
    const report = (msg) => problems.push(`${where}: ${msg}`);

    if (ids.has(survey.id)) report('duplicate id');
    ids.add(survey.id);

    if (!survey.question || survey.question.length > QUESTION_MAX) report(`question must be 1-${QUESTION_MAX} characters`);
    if (survey.question && !PRINTABLE_ASCII.test(survey.question)) report('question must be printable ASCII (it goes into share text)');
    if (survey.qualifier !== undefined && survey.qualifier.length > QUALIFIER_MAX) report(`qualifier must be at most ${QUALIFIER_MAX} characters`);
    if (!survey.source) report('missing source');
    if (!survey.asOf) report('missing asOf');
    if (!survey.items || survey.items.length !== 5) {
      report('must have exactly five items');
      continue;
    }
    const pool = lexicon[survey.category];
    if (!pool) report(`no lexicon pool for category "${survey.category}"`);

    const surveyNoise = survey.noise ?? [];
    const lookup = new Map((pool ?? []).map((e) => [normalise(e.name), e]));
    const items = survey.items.map((item, index) => {
      const noise = [...surveyNoise, ...(item.noise ?? [])];
      const spellings = [item.name, ...item.aliases, ...(lookup.get(normalise(item.name))?.aliases ?? [])];
      const keys = [...new Set(spellings.map((s) => normalise(s, noise).replace(/ /g, '')))].filter(Boolean);
      return { item, index, spellings, keys };
    });

    // Names and aliases must be unique across the five items.
    const owner = new Map();
    for (const { item, keys } of items) {
      for (const key of keys) {
        const other = owner.get(key);
        if (other && other !== item.name) report(`"${item.name}" and "${other}" both answer to "${key}"`);
        owner.set(key, item.name);
      }
    }

    // No spelling of one item may sit within typo distance of another item,
    // unless the pair is marked alike on purpose (North and South America).
    for (const a of items) {
      for (const b of items) {
        if (a === b) continue;
        if (a.item.alike?.includes(b.item.name) || b.item.alike?.includes(a.item.name)) continue;
        for (const ka of a.keys) {
          const max = allowance(ka.length);
          for (const kb of b.keys) {
            if (max > 0 && editDistance(ka, kb, max) <= max) {
              report(`"${ka}" (${a.item.name}) is within ${max} edits of "${kb}" (${b.item.name})`);
            }
          }
        }
      }
    }

    // Every spelling of every item must match that item and nothing else.
    for (const { item, index, spellings } of items) {
      for (const spelling of spellings) {
        const m = matchGuess(spelling, survey, lexicon);
        if (m.kind !== 'item' || m.index !== index) {
          report(`"${spelling}" should match ${item.name} but matched ${JSON.stringify(m)}`);
        }
      }
    }

    // The same name in two surveys must mean the same kind of thing.
    for (const { item } of items) {
      const key = normalise(item.name);
      const seen = categoryOf.get(key);
      if (seen && seen !== survey.category) report(`"${item.name}" is a ${survey.category} here but a ${seen} elsewhere`);
      categoryOf.set(key, survey.category);
    }
  }
  return problems;
}

/** CLI: load the TypeScript data and matcher through Vite, then print a report. */
async function main() {
  const { createServer } = await import('vite');
  const server = await createServer({ appType: 'custom', logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false } });
  try {
    const [{ SURVEYS }, { LEXICON }, match] = await Promise.all([
      server.ssrLoadModule('/src/data/surveys.ts'),
      server.ssrLoadModule('/src/data/lexicon.ts'),
      server.ssrLoadModule('/src/game/match.ts'),
    ]);
    const problems = validateSurveys({ surveys: SURVEYS, lexicon: LEXICON, ...match });
    if (problems.length) {
      for (const p of problems) console.error(p);
      console.error(`\nvalidate:surveys: ${problems.length} problem${problems.length === 1 ? '' : 's'}.`);
      process.exitCode = 1;
    } else {
      console.log(`validate:surveys: ${SURVEYS.length} surveys OK.`);
    }
  } finally {
    await server.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
