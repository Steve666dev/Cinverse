import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { WatchlistProvider } from './context/WatchlistContext.tsx';
import ErrorBoundary from './components/ErrorBoundary.tsx';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary name="Root">
      <WatchlistProvider>
        <App />
      </WatchlistProvider>
    </ErrorBoundary>
  </StrictMode>,
);