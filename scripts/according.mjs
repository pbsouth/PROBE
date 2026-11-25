/**
 * Every new PROBE question opens "According to <source>, ", so players see who
 * the answer comes from. The Studio's write-up checks and the idea pile's add
 * step use these; prompts played before 25 November 2026 do not open this way.
 */
const OPENING = /^According to ([^,]+), (\S.*)$/;
const SOURCE_MAX = 40;

/** The source and the rest of the question, or null when it does not open "According to <source>, ". */
export function splitAccording(q) {
  const m = OPENING.exec(q ?? '');
  return m ? { source: m[1].trim(), rest: m[2] } : null;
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
