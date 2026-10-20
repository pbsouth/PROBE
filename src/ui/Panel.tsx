import { forwardRef, type HTMLAttributes, type ReactNode } from 'react';
import { cx } from './cx';
import styles from './Panel.module.css';

export type PanelTone = 'raised' | 'casing' | 'sunken' | 'plate';

export interface PanelProps extends HTMLAttributes<HTMLElement> {
  tone?: PanelTone;
  as?: 'div' | 'section' | 'header' | 'footer' | 'main';
  children?: ReactNode;
}

/** A bevelled pixel surface. Every surface in the datapad is one of these four tones. */
export const Panel = forwardRef<HTMLElement, PanelProps>(function Panel(
  { tone = 'raised', as: Tag = 'div', className, children, ...rest },
  ref,
) {
  return (
    <Tag ref={ref as never} className={cx(styles.panel, styles[tone], className)} {...rest}>
      {children}
    </Tag>
  );
});
