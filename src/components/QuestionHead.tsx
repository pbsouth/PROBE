import styles from './QuestionHead.module.css';

export interface QuestionHeadProps {
  question: string;
  /** Printed small above the question: which prompt of the round this is. */
  eyebrow?: string;
}

/** The survey question in the legible face. */
export function QuestionHead({ question, eyebrow }: QuestionHeadProps) {
  return (
    <div className={styles.head} data-question>
      {eyebrow && <p className={styles.eyebrow}>{eyebrow}</p>}
      <h2 className={styles.question}>{question}</h2>
    </div>
  );
}
