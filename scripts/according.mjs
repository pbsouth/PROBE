/**
 * Every new PROBE question opens "According to <source>, ", so players see who
 * the answer comes from. The Studio's write-up checks and the idea pile's add
 * step use these; prompts played before 25 November 2026 do not open this way.
 */
const OPENING = /^According to ([^,]+), (\S.*)$/;
const SOURCE_MAX = 40;
/**
 * Words a source's name never has but a question does. Without the comma after
 * the source, the opening runs on to the question's next comma ("According to
 * NOAA how many legs..., claws included?"), and these give it away.
 */
const QUESTION_WORDS = /\b(how|what|which|who|whom|whose|when|where|why|most|least|biggest|largest|smallest|highest|lowest|longest|shortest|richest|top)\b/i;
/** The WHO is a source, so the acronym never reads as the word "who". */
const hasQuestionWord = (source) => QUESTION_WORDS.test(source.replace(/\bWHO\b/g, ''));

/** The source and the rest of the question, or null when it does not open "According to <source>, ". */
export function splitAccording(q) {
  const m = OPENING.exec(q ?? '');
  if (!m || hasQuestionWord(m[1])) return null;
  return { source: m[1].trim(), rest: m[2] };
}

/** What is wrong with a question's opening, if anything. */
export function openingProblems(q) {
  const split = splitAccording(q);
  if (!split) return ['The question must open "According to <source>, ".'];
  const problems = [];
  if (/wikipedia/i.test(split.source)) problems.push('Name the original source, not Wikipedia.');
  if (split.source.length > SOURCE_MAX) problems.push(`Keep the source name to ${SOURCE_MAX} characters or fewer.`);
  return problems;
}

/** A question for a one-line list in the Studio: what is asked first, then the source, so lines that all open "According to" still tell apart. */
export function listQuestion(q) {
  const split = splitAccording(q);
  if (!split) return q;
  return `${split.rest.charAt(0).toUpperCase()}${split.rest.slice(1)} · ${split.source}`;
}

/** First words that are never a name, so they are lowercased after the opening. */
const PLAIN_WORD = /^(how|what|which|who|whom|whose|when|where|why|the|a|an|in|on|of|for|by|from|at|to|with|is|are|was|were|do|does|did|can|has|have|had|most|least|fewest|many|much|every|each)$/i;
/** First words that are plain on their own but also open names (Top Gun, Best Buy, West Virginia, Ernest Hemingway). */
const MAYBE_NAME = /^(top|first|last|next|all|average|total|best|worst|[a-z]+est)$/i;
/** Names that end like a superlative. */
const NAMED_EST = /^(everest|budapest|bucharest|brest)$/i;
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const firstWord = (text) => (text ?? '').match(/^[^\s,?.!:;]+/)?.[0] ?? '';

/**
 * How what follows the opening starts: lowercased when its first word is plainly
 * not a name, as it was when an earlier draft had it, or null when it cannot tell
 * a name ("Germany") from a word ("Cities").
 */
function lead(rest, earlierRest) {
  if (/^[a-z0-9$]/.test(rest)) return rest;
  const lower = rest.charAt(0).toLowerCase() + rest.slice(1);
  const word = firstWord(rest);
  // After the opening every word sits mid-sentence, so the earlier question shows the case this one takes.
  const before = (earlierRest ?? '').split(/[^A-Za-z0-9'$]+/).find((w) => w.toLowerCase() === word.toLowerCase());
  if (before) return before === word ? rest : lower;
  if (PLAIN_WORD.test(word)) return lower;
  if (MAYBE_NAME.test(word) && !NAMED_EST.test(word)) {
    // With a capitalized word after it, it may be the start of a name: that takes a writer.
    return /^[A-Z][a-z]+(?:'s)? [A-Z][a-z]/.test(rest) ? null : lower;
  }
  // An acronym (US, NFL) or a two-word name (Tom Brady, New York's) keeps its capital.
  if (/^[A-Z0-9]{2,}$/.test(word) || /^[A-Z][a-z]+ [A-Z][a-z]/.test(rest)) return rest;
  return null;
}

/**
 * The question with its "According to <source>, " opening put right, when that
 * takes no judgement: a fix-up that dropped the opening an earlier draft had, a
 * missing comma after the source, "Per X," or a trailing "according to X". Null
 * when it needs a writer (no source to name, or Wikipedia, or a first word that
 * may be a name), and the question as it is when its opening is already fine.
 */
export function repairOpening(question, { citation, earlier } = {}) {
  const q = String(question ?? '').replace(/\s+/g, ' ').trim().replace(/^according to /i, 'According to ');
  if (!openingProblems(q).length) return q;
  if (splitAccording(q)) return null;
  const usable = (source) => Boolean(source) && !openingProblems(`According to ${source}, x`).length;
  const was = earlier && !openingProblems(earlier).length ? splitAccording(earlier) : null;
  const done = (source, rest) => {
    if (!usable(source) || rest === null) return null;
    const fixed = `According to ${source.trim()}, ${rest}`;
    return openingProblems(fixed).length ? null : fixed;
  };

  if (q.startsWith('According to ')) {
    // The source is there but the comma after it is not: find where the source a draft or citation names ends.
    const after = q.slice('According to '.length);
    const head = String(citation ?? '').split(/,|\(|:|;| - /)[0].trim();
    for (const name of [was?.source, head].filter(usable)) {
      const m = new RegExp(`^((?:the )?${escape(name.replace(/^the /i, ''))})[\\s:;-]+(\\S.*)$`, 'i').exec(after);
      if (!m) continue;
      const rest = lead(m[2], was?.rest) ?? (/^[A-Z][a-z]+'s /.test(m[2]) ? m[2] : null);
      const fixed = done(m[1], rest);
      if (fixed) return fixed;
    }
    return null;
  }
  const per = /^(?:as per|per|based on) ([^,]+), (\S.*)$/i.exec(q);
  if (per) return done(per[1], lead(per[2], was?.rest));
  const trailing = /^(.+?),? according to ([^,?.!]+)([?.!]?)$/i.exec(q);
  if (trailing) return done(trailing[2], lead(`${trailing[1]}${trailing[3]}`, was?.rest));
  if (was) return done(was.source, lead(q, was.rest));
  return null;
}
