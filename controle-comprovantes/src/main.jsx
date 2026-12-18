import React, { Suspense, lazy } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';

// Tela de consentimento do OAuth (conector do Claude): carrega o supabase-js so aqui.
const ConsentScreen = lazy(() => import('./components/ConsentScreen.jsx'));
const consentimento = window.location.pathname === '/oauth/consent';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    {consentimento ? (
      <Suspense fallback={null}><ConsentScreen /></Suspense>
    ) : (
      <App />
    )}
  </React.StrictMode>
);
