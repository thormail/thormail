import { findPatternRisk } from '@thormail/shared/safe-pattern';
import { testPattern } from './patterns.ts';

/** @throws {SlowPatternError} If it is a pattern that needs too much time for this text. */
export type Matcher = (text: string) => boolean;

export interface WeightedAdapter {
    adapter: string;
    priority: number | string;
}

export interface Rule {
    fieldPath: string;
    matches: Matcher;
    adapters: WeightedAdapter[];
}

/** Reads a path such as `data.user.country`. Only the fields of the message itself can be read. */
export function readField(message: unknown, path: string): unknown {
    let value = message;
    for (const name of path.split('.')) {
        if (value === undefined || value === null || !Object.hasOwn(Object(value), name)) return undefined;
        value = (value as Record<string, unknown>)[name];
    }
    return value;
}

/** @throws If the type is unknown or the regular expression is not valid. */
export function createMatcher(type: string, expected: string): Matcher {
    const lower = expected.toLowerCase();
    switch (type) {
        case 'exact': return text => text === expected;
        case 'prefix': return text => text.startsWith(expected);
        case 'suffix': return text => text.endsWith(expected);
        case 'contains': return text => text.toLowerCase().includes(lower);
        case 'domain': return text => {
            const at = text.lastIndexOf('@');
            const domain = text.slice(at + 1).trim().toLowerCase();
            return at >= 0 && (domain === lower || domain.endsWith(`.${lower}`));
        };
        case 'regex': {
            const risk = findPatternRisk(expected);
            // The dashboard has the words of each reason.
            if (risk) throw new Error(`rule.unsafe_${risk}`);
            const expression = new RegExp(expected);
            return text => testPattern(expression, text);
        }
        default: throw new Error(`Unknown match type: ${type}`);
    }
}

/** Picks one adapter at random by weight. When nobody has weight, all have the same chance. */
function pick(adapters: WeightedAdapter[], random: () => number): string | undefined {
    const weights = adapters.map(({ priority }) => Math.max(0, Number(priority) || 0));
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    if (total === 0) return adapters[Math.floor(random() * adapters.length)]?.adapter;

    let position = random() * total;
    return adapters.find((_, index) => (position -= weights[index] ?? 0) < 0)?.adapter;
}

/** Returns the adapter of the first rule that matches and has an active adapter. */
export function chooseAdapter({ rules, message, isActive, random = Math.random }: {
    rules: Rule[];
    message: unknown;
    isActive: (adapter: string) => boolean;
    random?: () => number;
}): string | undefined {
    for (const { fieldPath, matches, adapters } of rules) {
        const value = readField(message, fieldPath);
        if (value === undefined || value === null || !matches(String(value))) continue;
        const adapter = pick(adapters.filter(candidate => isActive(candidate.adapter)), random);
        if (adapter) return adapter;
    }
    return undefined;
}
