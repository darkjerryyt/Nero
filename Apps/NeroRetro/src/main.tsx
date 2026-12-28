import React from 'react';
import ReactDOM from 'react-dom/client';
import '@nero/platform/theme.css';
import '@nero/gaming/theme.css';
import './styles.css';
import { initPlatform } from '@nero/platform';
import App from './App';

initPlatform()
  .catch((e) => console.error('[NeroRetro] Plattform-Initialisierung fehlgeschlagen', e))
  .finally(() => {
    ReactDOM.createRoot(document.getElementById('root')!).render(
      <React.StrictMode>
        <App />
      </React.StrictMode>,
    );
  });
