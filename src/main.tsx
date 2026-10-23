import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/global.css';
import './motion/keyframes.css';
import { App } from './App';
import { CLOCK, DURATION, UI_MOTION } from './motion/tokens';

// CSS-side loops read their timing from the motion tokens.
document.documentElement.style.setProperty('--blink-period', `${DURATION.blink}ms`);
document.documentElement.style.setProperty('--tick-duration', `${CLOCK.tick}ms`);
for (const [name, duration] of Object.entries(UI_MOTION)) {
  document.documentElement.style.setProperty(`--motion-${name}`, `${duration}ms`);
}

/**
 * Settles once every stylesheet in the page has loaded (or failed). Safari can run this module before the
 * stylesheet arrives, and the scene reads its palette and pixel unit from the tokens once, as it starts:
 * without them it paints the whole sky in its magenta fallback until the page is reloaded.
 */
function stylesheetsLoaded(): Promise<unknown> {
  const pending = [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].filter((link) => !link.sheet);
  return Promise.all(
    pending.map(
      (link) =>
        new Promise((settle) => {
          link.addEventListener('load', settle, { once: true });
          link.addEventListener('error', settle, { once: true });
        }),
    ),
  );
}

const mount = document.getElementById('root');
if (!mount) throw new Error('PROBE: #root is missing from index.html');
const root = createRoot(mount);

// Review screens exist only in dev builds; these branches are removed from production.
if (import.meta.env.DEV && location.pathname.replace(/\/+$/, '') === '/dev/kit') {
  void import('./dev/Kit').then(({ Kit }) =>
    root.render(
      <StrictMode>
        <Kit />
      </StrictMode>,
    ),
  );
} else if (import.meta.env.DEV && location.pathname.replace(/\/+$/, '') === '/dev/tipping') {
  void import('./dev/TippingPreview').then(({ TippingPreview }) =>
    root.render(
      <StrictMode>
        <TippingPreview />
      </StrictMode>,
    ),
  );
} else if (import.meta.env.DEV && location.pathname.replace(/\/+$/, '') === '/dev/tip-icons') {
  void import('./dev/TipIcons').then(({ TipIcons }) =>
    root.render(
      <StrictMode>
        <TipIcons />
      </StrictMode>,
    ),
  );
} else {
  void stylesheetsLoaded().then(() =>
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    ),
  );
}
