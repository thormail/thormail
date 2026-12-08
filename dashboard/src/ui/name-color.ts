/** All of them are readable with white letters. */
const COLORS = Array.from({ length: 7 }, (_, index) => `var(--logo-${index + 1})`);

/** The same name always has the same colour, so people find it again by its colour. */
export const colorOfName = (name: string): string =>
    COLORS[[...name].reduce((sum, letter) => (sum * 31 + (letter.codePointAt(0) ?? 0)) >>> 0, 7) % COLORS.length] ?? 'var(--neutral)';
