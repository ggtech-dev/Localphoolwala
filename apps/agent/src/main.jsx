import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '@phoolwala/shared/ui.css';
import './app.css';
import { ToastProvider } from '@phoolwala/shared/ui.jsx';
import { SessionProvider } from '@phoolwala/shared/shell.jsx';
import { api } from './api.js';
import App from './App.jsx';
import { registerServiceWorker } from '@phoolwala/shared/pwa.jsx';
import { registerStrings } from '@phoolwala/shared/i18n.jsx';
import { stopAlertsOnThisDevice } from '@phoolwala/shared/alerts.jsx';
import { te as sharedTe } from '@phoolwala/shared/te.js';

registerServiceWorker();
registerStrings({ te: sharedTe });

const loadMe = () => api.get('/agent/me');

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <SessionProvider api={api} loadMe={loadMe} onSignOut={stopAlertsOnThisDevice}>
          <App />
        </SessionProvider>
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
);
