/** Why write-ups failed, sorted into what the editor can do about them. */

export type FailureGroup = 'source' | 'rule' | 'other';

export const FAILURE_GROUPS: Record<FailureGroup, { title: string; note: string }> = {
  source: { title: 'No settled answer', note: 'No single source settles the answer, so trying again rarely helps.' },
  rule: { title: 'Broke a format rule', note: 'The write-up missed a rule, such as the opening, five items or an answer category. Trying again often works.' },
  other: { title: 'Other', note: '' },
};

/** Sources missing, paywalled, in disagreement or tied: the facts do not give one answer. */
const NO_SETTLED_ANSWER = /\bno (\w+ ){0,2}source|sources? disagree|\bdisagree|never disclosed|publishes no|paywalled|no clean top|tied for/i;
/** The draft broke one of the prompt rules (scripts/according.mjs, the rank and estimate checks). */
const BROKE_A_RULE = /must open|exactly five|five items|allowed categor|\bcategory\b|should match|estimate rules|log slider/i;

export function failureGroup(reason: string): FailureGroup {
  if (NO_SETTLED_ANSWER.test(reason)) return 'source';
  if (BROKE_A_RULE.test(reason)) return 'rule';
  return 'other';
}

/** A reason in words: a lexicon clash printed as JSON becomes "more than one answer (...)". */
export function plainFailure(reason: string): string {
  return reason.replace(/\{"kind":"ambiguous","names":(\[[^\]]*\])\}/g, (match, list: string) => {
    try {
      const names = JSON.parse(list) as string[];
      return `more than one answer (${names.map((n) => `"${n}"`).join(' or ')})`;
    } catch {
      return match;
    }
  });
}
