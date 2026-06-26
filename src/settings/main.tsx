import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../panel/panel.css';
import { SettingsApp } from './SettingsApp';

createRoot(document.getElementById('settings-root')!).render(
  <StrictMode>
    <SettingsApp />
  </StrictMode>,
);
