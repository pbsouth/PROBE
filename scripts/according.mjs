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

/** The source and the rest of the question, or null when it does not open "According to <source>, ". */
export function splitAccording(q) {
  const m = OPENING.exec(q ?? '');
  if (!m || QUESTION_WORDS.test(m[1])) return null;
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
