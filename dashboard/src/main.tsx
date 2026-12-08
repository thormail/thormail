import '@fontsource-variable/inter';
import './styles/tokens.css';
import './styles/base.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app.tsx';
import { PreferencesProvider } from './preferences.tsx';
import { createServices, ServicesContext } from './services.ts';

// After an update, the screens that this page has not loaded yet have other names. One reload gets the new page.
const RELOAD_KEY = 'thormail_reload';
window.addEventListener('vite:preloadError', () => {
    const isRecent = Date.now() - Number(sessionStorage.getItem(RELOAD_KEY)) < 60_000;
    if (isRecent) return;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
    window.location.reload();
});

createRoot(document.getElementById('root')!).render(
    <StrictMode>
        <ServicesContext value={createServices()}>
            <PreferencesProvider>
                <App />
            </PreferencesProvider>
        </ServicesContext>
    </StrictMode>
);
