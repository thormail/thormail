/** `openssl rand -hex 16` gives 32 characters: 128 bits, the least that a guess cannot reach. */
const MIN_LENGTH = 32;
const DISTINCT_CHARACTERS = 10;

/**
 * Whether a secret looks easy to guess: short, made of few characters, or a word of an example.
 * It only warns: refusing it would stop an installation that works, and ENCRYPTION_KEY cannot change without its data.
 */
export function isWeakSecret(secret: string): boolean {
    return secret.length < MIN_LENGTH
        || new Set(secret).size < DISTINCT_CHARACTERS
        || /change|secret|example|password|thormail/i.test(secret);
}

/** The names of the secrets that look weak, for a warning when the process starts. */
export const findWeakSecrets = (secrets: Record<string, string>): string[] =>
    Object.entries(secrets).filter(([, value]) => isWeakSecret(value)).map(([name]) => name);
