/**
 * Reads environment variables and reports every problem at once.
 * An empty variable counts as not set, because Docker Compose passes unset variables as empty.
 */
export class EnvReader {
    readonly #source: Record<string, string | undefined>;
    readonly #problems: string[] = [];

    constructor(source: Record<string, string | undefined>) {
        this.#source = source;
    }

    optional(name: string): string | undefined {
        return this.#source[name] || undefined;
    }

    string(name: string, defaultValue?: string): string {
        const value = this.optional(name) ?? defaultValue;
        if (value === undefined) {
            this.#problems.push(`${name} is required`);
            return '';
        }
        return value;
    }

    integer(name: string, defaultValue: number, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}): number {
        const text = this.optional(name);
        if (text === undefined) return defaultValue;
        const value = Number(text);
        if (!Number.isInteger(value) || value < min || value > max) {
            this.#problems.push(`${name} must be a whole number of at least ${min}`);
            return defaultValue;
        }
        return value;
    }

    boolean(name: string, defaultValue: boolean): boolean {
        const text = this.optional(name);
        return text === undefined ? defaultValue : ['true', '1', 'yes'].includes(text.toLowerCase());
    }

    /** A problem that a caller found in a value, reported with the others. */
    problem(text: string): void {
        this.#problems.push(text);
    }

    /** Throws one error that names every missing or invalid variable. Call it after reading them all. */
    assertValid(): void {
        if (this.#problems.length > 0) {
            throw new Error(`Invalid configuration:\n- ${this.#problems.join('\n- ')}`);
        }
    }
}
