/** One adapter of a rule. With several, each one takes its part of the messages. */
export interface RuleAdapter {
    adapter: string;
    /** Its weight against the others. */
    priority: number;
}

/** Which messages go out with which adapters. The first rule that matches decides. */
export interface Rule {
    id: string;
    name: string;
    is_active: boolean;
    /** The highest goes first. */
    priority: number;
    /** Where the value is in the message, such as `to` or `data.country`. */
    field_path: string;
    match_type: string;
    match_value: string;
    adapters: RuleAdapter[];
}

/** Which messages a rule is for. */
export type Condition = Pick<Rule, 'field_path' | 'match_type' | 'match_value'>;

/** What most people need, with the field and the comparison already chosen. */
export const SIMPLE_KINDS = {
    domain: { field_path: 'to', match_type: 'domain' },
    person: { field_path: 'to', match_type: 'exact' },
    subject: { field_path: 'subject', match_type: 'contains' }
} as const;
export const RULE_KINDS = ['domain', 'person', 'subject', 'other'] as const;
export type RuleKind = typeof RULE_KINDS[number];

export const findKind = ({ field_path: path, match_type: type }: Omit<Condition, 'match_value'>): RuleKind =>
    RULE_KINDS.find(kind => kind !== 'other' && SIMPLE_KINDS[kind].field_path === path && SIMPLE_KINDS[kind].match_type === type) ?? 'other';

/** People write a domain as `@gmail.com` or with a whole address, and that would never match. */
export function cleanCondition({ field_path: path, match_type: type, match_value: value }: Condition): Condition {
    return { field_path: path.trim(), match_type: type, match_value: type === 'domain' ? value.slice(value.lastIndexOf('@') + 1).trim() : value };
}

/** The ones that everybody has. The others depend on what the application sends. */
export const COMMON_FIELDS = ['to', 'subject', 'type'] as const;
export const MATCH_TYPES = ['domain', 'exact', 'contains', 'prefix', 'suffix', 'regex'] as const;

export const isCommonField = (path: string): path is typeof COMMON_FIELDS[number] => COMMON_FIELDS.some(field => field === path);
export const isMatchType = (type: string): type is typeof MATCH_TYPES[number] => MATCH_TYPES.some(name => name === type);

/** The part of the messages that goes to each adapter, from 0 to 100. Without weights, all have the same. */
export function shareOut(adapters: RuleAdapter[]): number[] {
    const weights = adapters.map(({ priority }) => Math.max(0, Number(priority) || 0));
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    return weights.map(weight => total > 0 ? weight / total * 100 : 100 / weights.length);
}

/** The order after a rule moves one place. */
export function moveRule(rules: Pick<Rule, 'id'>[], index: number, change: -1 | 1): string[] {
    const ids = rules.map(({ id }) => id);
    const [moved] = ids.splice(index, 1);
    if (moved) ids.splice(Math.max(0, index + change), 0, moved);
    return ids;
}

/** A message that only has one field: `data.country` becomes `{ data: { country } }`. */
export const createExample = (path: string, value: string): unknown =>
    path.split('.').reduceRight<unknown>((inner, name) => ({ [name]: inner }), value);
