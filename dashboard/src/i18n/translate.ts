import { ApiError } from '../api/client.ts';
import { en, type TextKey } from './en.ts';
import { es } from './es.ts';

export type Language = 'en' | 'es';
export type Values = Record<string, unknown>;

const TEXTS: Record<Language, Record<TextKey, string>> = { en, es };

const isKey = (text: string): text is TextKey => Object.hasOwn(en, text);

export const translate = (language: Language, key: TextKey, values: Values = {}): string =>
    TEXTS[language][key].replace(/\{(\w+)\}/g, (mark, name: string) => String(values[name] ?? mark));

/** For the errors without their own text. */
const BY_STATUS: Record<number, TextKey> = {
    400: 'errors.invalid', 403: 'errors.forbidden', 404: 'errors.gone', 409: 'errors.changed', 413: 'errors.too_large', 429: 'errors.too_many', 503: 'errors.busy'
};

/** The errors that a user can solve are keys of the texts. The others are for developers, in English, and are not shown. */
export function describeError(language: Language, error: unknown): string {
    if (!(error instanceof ApiError)) return translate(language, 'errors.unexpected');
    return translate(language, isKey(error.message) ? error.message : BY_STATUS[error.status] ?? 'errors.unexpected', error.details);
}
