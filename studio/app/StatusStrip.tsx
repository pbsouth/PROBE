import type { Overview } from './api';
import { siteStatus } from './status';

/** The line every page opens on: what players see, and the one thing that fixes it. */
export function StatusStrip({ overview, onPublish, onIdeas }: { overview: Overview; onPublish: () => void; onIdeas: () => void }) {
  const { tone, text, action } = siteStatus(overview);
  return (
    <div className={`strip ${tone}`} role="status">
      <span className="strip-dot" aria-hidden="true" />
      <span className="strip-text">{text}</span>
      {action === 'publish' && <button type="button" className="btn primary small" onClick={onPublish}>Publish</button>}
      {action === 'ideas' && <button type="button" className="btn small" onClick={onIdeas}>Find ideas</button>}
    </div>
  );
}
