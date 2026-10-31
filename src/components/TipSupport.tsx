import { useId } from 'react';
import buttonStyles from '../ui/Button.module.css';
import { cx } from '../ui/cx';
import { PixelIcon } from '../ui/PixelArt';
import { Modal } from './Modal';
import styles from './TipSupport.module.css';

// Stripe collects tips; PROBE sends the Junglekeepers donations manually.
const TIP_PAYMENT_LINK = 'https://buy.stripe.com/6oU00icoJbAB4NsdAh0RG03';
const TEST_CHECKOUT = new URL(TIP_PAYMENT_LINK).pathname.startsWith('/test_');

/** The header's support dialog; the round results no longer carry it. */
export function TipSupport({ inDialog = false }: { inDialog?: boolean }) {
  const id = useId();
  const titleId = `${id}-title`;
  const disclosureId = `${id}-disclosure`;
  const testId = `${id}-test`;
  return (
    <section className={cx(styles.support, inDialog && styles.inDialog)} aria-labelledby={titleId}>
      <h3 id={titleId} className={styles.supportTitle}>
        {inDialog && <PixelIcon name="gift" scale={2} className={styles.gift} />}
        Enjoyed today's probe?
      </h3>
      <p id={disclosureId} className={styles.supportCopy}>
        Support PROBE with a tip. We donate 50% of every tip to Junglekeepers to help save the Amazon.{' '}
        <a className={styles.learnMoreLink} href="https://junglekeepers.org/" target="_blank" rel="noopener noreferrer">
          Learn more here<span className="visually-hidden"> about Junglekeepers (opens in a new tab)</span>
        </a>.
      </p>
      {inDialog && (
        <>
          <a
            className={cx(buttonStyles.button, buttonStyles.tip, buttonStyles.small, styles.tipLink)}
            href={TIP_PAYMENT_LINK}
            target="_blank"
            rel="noopener noreferrer"
            aria-describedby={TEST_CHECKOUT ? `${disclosureId} ${testId}` : disclosureId}
            data-tip-link
          >
            <span className={buttonStyles.content}>
              Tip PROBE<span className="visually-hidden"> (opens in a new tab)</span>
            </span>
          </a>
          {TEST_CHECKOUT && <p id={testId} className={styles.testNote}>Test checkout. No real payment.</p>}
        </>
      )}
    </section>
  );
}

export function TipDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Support PROBE" hideTitle onClose={onClose}>
      <TipSupport inDialog />
    </Modal>
  );
}
