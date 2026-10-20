import styles from './QuestionHead.module.css';

export interface QuestionHeadProps {
  question: string;
  qualifier?: string | undefined;
}

/** The survey question in the legible face, its exact measure beneath in small caps. */
export function QuestionHead({ question, qualifier }: QuestionHeadProps) {
  return (
    <hgroup className={styles.head} data-question>
      <h2 className={styles.question}>{question}</h2>
      {qualifier && <p className={styles.qualifier}>{qualifier}</p>}
    </hgroup>
  );
}
