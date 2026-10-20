import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/global.css';
import { App } from './App';

const mount = document.getElementById('root');
if (!mount) throw new Error('PROBE: #root is missing from index.html');
const root = createRoot(mount);

// The primitive review sheet exists only in dev builds; the branch is removed from production.
if (import.meta.env.DEV && location.pathname.replace(/\/+$/, '') === '/dev/kit') {
  void import('./dev/Kit').then(({ Kit }) =>
    root.render(
      <StrictMode>
        <Kit />
      </StrictMode>,
    ),
  );
} else {
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
