import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './panel.css';
import { App } from './App';

const root = document.getElementById('yetiaio-root');
if (root) {
  const asin = new URLSearchParams(location.search).get('asin') ?? '';
  createRoot(root).render(
    <StrictMode>
      <App asin={asin} />
    </StrictMode>,
  );
}
