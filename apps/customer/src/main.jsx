import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '@phoolwala/shared/ui.css';
import './app.css';
// The original LocalPhoolwala shop look for the home page, header, footer and bottom bar
import '@fontsource/poppins/latin-500.css';
import '@fontsource/poppins/latin-600.css';
import '@fontsource/poppins/latin-700.css';
import '@fontsource/noto-sans-telugu/telugu-400.css';
import '@fontsource/noto-sans-telugu/telugu-600.css';
import '@fontsource/noto-sans-telugu/telugu-700.css';
import './site/site.css';
import './site/site-extra.css';
import { registerServiceWorker } from './site/pwa.js';
import { ToastProvider } from '@phoolwala/shared/ui.jsx';
import { SessionProvider } from '@phoolwala/shared/shell.jsx';
import { api } from './api.js';
import { StoreProvider } from './store.jsx';
import App from './App.jsx';

registerServiceWorker();

const loadMe = () => api.get('/customer/me');

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <SessionProvider api={api} loadMe={loadMe}>
          <StoreProvider>
            <App />
          </StoreProvider>
        </SessionProvider>
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
);
