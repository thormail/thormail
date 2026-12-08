import { isObject, type JsonObject } from '@thormail/shared/json';
import { HttpError } from './errors.ts';

export function readObject(body: unknown): JsonObject {
    if (!isObject(body)) throw new HttpError(400, 'The request body must be a JSON object');
    return body;
}

/** Returns the text, or undefined if it is missing, empty or not a text. */
export function readText(body: JsonObject, name: string): string | undefined {
    const value = body[name];
    return typeof value === 'string' && value !== '' ? value : undefined;
}

const MAX_SHORT_TEXT = 255;

/** @throws {HttpError} 400 if the text is missing, empty or too long. */
export function readRequiredText(body: JsonObject, name: string, maxLength = MAX_SHORT_TEXT): string {
    const text = readText(body, name);
    if (!text) throw new HttpError(400, `"${name}" is required`);
    if (text.length > maxLength) throw new HttpError(400, `"${name}" is too long`);
    return text;
}

/** Returns undefined if it is missing. Any other value than the options is an error. */
export function readOption<Option extends string>(body: JsonObject, name: string, options: readonly Option[]): Option | undefined {
    const value = body[name];
    if (value === undefined || value === null || value === '') return undefined;
    if (!options.includes(value as Option)) throw new HttpError(400, `"${name}" must be one of: ${options.join(', ')}`);
    return value as Option;
}

/** The largest number of an integer column. */
export const MAX_INTEGER = 2 ** 31 - 1;

export function readInteger(body: JsonObject, name: string, { defaultValue, min, max }: { defaultValue: number; min: number; max: number }): number {
    const value = body[name];
    if (value === undefined || value === null || value === '') return defaultValue;
    const number = Number(value);
    if (!Number.isInteger(number) || number < min || number > max) {
        throw new HttpError(400, `${name} must be a whole number from ${min} to ${max}`);
    }
    return number;
}
