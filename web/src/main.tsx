import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { VibeToaster, getDesign, setDesign } from 'vibe-design';
import { App } from './App';
import { ConfirmProvider } from './components/confirm';
import './index.css';

// le thème Legacy a été retiré en 3.0 : un appareil qui l'avait choisi repasse sur Vibe Design
if (getDesign() !== 'vibe') setDesign('vibe');

const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: (n, e) => n < 1 && (e as { status?: number }).status !== 401 } } });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      <BrowserRouter>
        <ConfirmProvider>
          <App />
        </ConfirmProvider>
      </BrowserRouter>
      <VibeToaster />
    </QueryClientProvider>
  </StrictMode>,
);

if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('/sw.js').catch(() => {});
