import type { Language } from './i18n/translate.ts';

/** The product writes 1,234.5 in every language, and the Spanish of Mexico is the one that does it. */
const NUMBER_LOCALES: Record<Language, string> = { en: 'en', es: 'es-MX' };
const MAX_LONG_NUMBER = 100_000;

/** A large number is short, such as 1.2M, unless it must be exact. */
export const formatNumber = (language: Language, value: number, { isExact = false } = {}): string =>
    value.toLocaleString(NUMBER_LOCALES[language], {
        useGrouping: 'always',
        ...isExact ? { maximumFractionDigits: 20 } : value >= MAX_LONG_NUMBER && { notation: 'compact', maximumFractionDigits: 1 }
    });

export const formatPercent = (language: Language, value: number): string => `${value.toLocaleString(NUMBER_LOCALES[language], { maximumFractionDigits: 1 })}%`;

/** A number as a person writes it, with or without the commas. With a comma in another place nobody knows what it means, so it is not one. */
export function readNumber(text: string): number | undefined {
    const written = text.trim();
    return /^(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/.test(written) ? Number(written.replaceAll(',', '')) : undefined;
}

/** For the lists: the day and the time of something recent. */
export const SHORT_DATE: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', second: '2-digit' };

/** For what will happen, which can be in another year. */
export const LATER_DATE: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' };

/** For example `12 min` or `2 d 5 h`. */
export function formatMinutes(minutes: number): string {
    if (minutes < 1) return '< 1 min';
    if (minutes < 60) return `${Math.round(minutes)} min`;
    const hours = Math.round(minutes / 60);
    return hours < 24 ? `${hours} h` : `${Math.floor(hours / 24)} d ${hours % 24} h`;
}

/** For what is usually fast: `0.4 s`, `35 s`, and from one minute the same as the rest. */
export function formatElapsed(milliseconds: number): string {
    const seconds = Math.max(0, milliseconds) / 1000;
    if (seconds >= 59.5) return formatMinutes(Math.max(1, seconds / 60));
    return `${seconds < 10 ? Math.round(seconds * 10) / 10 : Math.round(seconds)} s`;
}

/** The fields of a message can have any JSON value. */
export const toText = (value: unknown): string => typeof value === 'string' ? value : value === undefined || value === null ? '' : JSON.stringify(value);

const simplify = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** The items whose text has all the words, in any order, without looking at accents or capital letters. */
export function findByText<Item>(items: Item[], search: string, textOf: (item: Item) => string): Item[] {
    const words = simplify(search).split(/\s+/).filter(Boolean);
    if (words.length === 0) return items;
    return items.filter(item => {
        const text = simplify(textOf(item));
        return words.every(word => text.includes(word));
    });
}
