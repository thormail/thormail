import { Globe, Moon, Sun } from 'lucide-react';
import { usePreferences } from '../preferences.tsx';
import { Button } from './button.tsx';

export function LanguageButton() {
    const { t, language, toggleLanguage } = usePreferences();
    return <Button variant="quiet" onClick={toggleLanguage} aria-label={t('shell.language')} title={t('shell.language')}><Globe size={18} />{language.toUpperCase()}</Button>;
}

export function ThemeButton() {
    const { t, theme, toggleTheme } = usePreferences();
    const text = t(theme === 'dark' ? 'shell.light' : 'shell.dark');
    return <Button variant="quiet" onClick={toggleTheme} aria-label={text} title={text}>{theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}</Button>;
}
