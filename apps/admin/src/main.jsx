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

registerServiceWorker();

const loadMe = () => api.get('/admin/me').then((r) => ({ ...r.user, franchise: r.franchise }));

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <SessionProvider api={api} loadMe={loadMe}>
          <App />
        </SessionProvider>
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
);
