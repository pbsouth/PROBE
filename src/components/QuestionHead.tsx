import styles from './QuestionHead.module.css';

export interface QuestionHeadProps {
  question: string;
}

/** The survey question in the legible face. */
export function QuestionHead({ question }: QuestionHeadProps) {
  return (
    <div className={styles.head} data-question>
      <h2 className={styles.question}>{question}</h2>
    </div>
  );
}
