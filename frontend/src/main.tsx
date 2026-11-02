import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { applySavedTheme } from './themes/apply';
import './styles/app.css';

// Nothing renders until the theme has loaded, so a safe-for-work browser never shows another theme.
void applySavedTheme().then((theme) => {
  ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
    <React.StrictMode>
      <App initialTheme={theme} />
    </React.StrictMode>
  );
});

