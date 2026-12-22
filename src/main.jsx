import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ThemeProvider } from './context/ThemeContext.jsx';
import App from './App.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import VersionSync from './components/VersionSync.jsx';
import { startBackButton } from './lib/backButton.js';

startBackButton();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <ThemeProvider>
        <VersionSync><App /></VersionSync>
      </ThemeProvider>
    </ErrorBoundary>
  </StrictMode>
);
