import { createContext, type ReactNode, use, useEffect, useState } from 'react';
import { formatNumber, formatPercent } from './format.ts';
import type { TextKey } from './i18n/en.ts';
import { describeError, type Language, translate, type Values } from './i18n/translate.ts';

type Theme = 'light' | 'dark';

interface Preferences {
    language: Language;
    theme: Theme;
    toggleLanguage: () => void;
    toggleTheme: () => void;
    t: (key: TextKey, values?: Values) => string;
    tError: (error: unknown) => string;
    /** A large number is short, such as 1.2M, unless it must be exact. */
    number: (value: number, options?: { isExact?: boolean }) => string;
    percent: (value: number) => string;
    /** The date and the time, or only what the options say. */
    time: (value: string, options?: Intl.DateTimeFormatOptions) => string;
}

// The browsers of the users already have these names.
const LANGUAGE_KEY = 'thor_mail_locale';
const THEME_KEY = 'thormail_theme';

const PreferencesContext = createContext<Preferences | undefined>(undefined);

export function usePreferences(): Preferences {
    const preferences = use(PreferencesContext);
    if (!preferences) throw new Error('The preferences are missing');
    return preferences;
}

function readLanguage(): Language {
    const language = localStorage.getItem(LANGUAGE_KEY) ?? navigator.language.split('-')[0];
    return language === 'es' ? 'es' : 'en';
}

function readTheme(): Theme {
    const theme = localStorage.getItem(THEME_KEY);
    if (theme === 'light' || theme === 'dark') return theme;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function PreferencesProvider({ children }: { children: ReactNode }) {
    const [language, setLanguage] = useState(readLanguage);
    const [theme, setTheme] = useState(readTheme);
    useEffect(() => { document.documentElement.lang = language; }, [language]);
    useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);

    return (
        <PreferencesContext value={{
            language, theme,
            toggleLanguage: () => {
                const next = language === 'en' ? 'es' : 'en';
                localStorage.setItem(LANGUAGE_KEY, next);
                setLanguage(next);
            },
            toggleTheme: () => {
                const next = theme === 'light' ? 'dark' : 'light';
                localStorage.setItem(THEME_KEY, next);
                setTheme(next);
            },
            t: (key, values) => translate(language, key, values),
            tError: error => describeError(language, error),
            number: (value, options) => formatNumber(language, value, options),
            percent: value => formatPercent(language, value),
            time: (value, options = { dateStyle: 'medium', timeStyle: 'medium' }) => new Date(value).toLocaleString(language, options)
        }}>
            {children}
        </PreferencesContext>
    );
}
