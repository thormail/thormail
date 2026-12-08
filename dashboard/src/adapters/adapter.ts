import type { AdapterField } from '@thormail/shared/adapters/types';

/** An adapter that this workspace can use, with its configuration if it has one. */
export interface Adapter {
    identifier: string;
    name: string;
    description?: string;
    /** The kind of message. Without it, email. */
    type?: string;
    /** The copies of an adapter have the same one. */
    group: string;
    schema: AdapterField[];
    isConfigured: boolean;
    customName: string;
    /** Only an owner receives them. */
    credentials: Record<string, unknown>;
    priority: number;
    isActive: boolean;
    healthScore: number;
    /** 0 means no limit. */
    monthlyQuota: number;
    quotaResetDay: number;
    quotaUsage: number;
}

/** The name that the user wrote, or the one of the provider with the number of the copy: `SMTP 2`. */
export function nameOf({ identifier, name, customName }: Pick<Adapter, 'identifier' | 'name' | 'customName'>): string {
    const copy = /_(\d)$/.exec(identifier)?.[1];
    return customName || (copy ? `${name} ${copy}` : name);
}

export type AdapterState = 'active' | 'paused' | 'full' | 'failing';

const MIN_HEALTH = 50;

/** If it can send now. The backend uses the same order and limits. */
export function stateOf({ isActive, monthlyQuota, quotaUsage, healthScore }: Adapter): AdapterState {
    if (!isActive) return 'paused';
    if (monthlyQuota > 0 && quotaUsage >= monthlyQuota) return 'full';
    return healthScore < MIN_HEALTH ? 'failing' : 'active';
}

/** The ones that work now, in the order in which they are used. */
export const listConfigured = (adapters: Adapter[]): Adapter[] =>
    adapters.filter(({ isConfigured }) => isConfigured).sort((a, b) => b.priority - a.priority || nameOf(a).localeCompare(nameOf(b)));

/** Each installed adapter once, with its first copy that is free. */
export function listAvailable(adapters: Adapter[]): Adapter[] {
    const free = adapters.filter(({ isConfigured }) => !isConfigured);
    return free.filter((adapter, index) => free.findIndex(({ group }) => group === adapter.group) === index).sort((a, b) => a.name.localeCompare(b.name));
}

/** These groups say how the messages are. All the others are about the account, also the ones that only one adapter has. */
const MESSAGE_GROUPS = new Set(['defaults', 'settings']);

/** The form in two short parts. An adapter whose fields are all of one kind has only the account. */
export function splitFields(fields: AdapterField[]): { account: AdapterField[]; messages: AdapterField[] } {
    const { account = [], messages = [] } = Object.groupBy(fields, ({ group }) => MESSAGE_GROUPS.has(group ?? '') ? 'messages' : 'account');
    return account.length > 0 ? { account, messages } : { account: messages, messages: [] };
}

/** The fields in the groups of the adapter, in the order in which they appear. */
export function groupFields(fields: AdapterField[]): [group: string, fields: AdapterField[]][] {
    const groups = new Map<string, AdapterField[]>();
    for (const field of fields) groups.set(field.group ?? '', [...groups.get(field.group ?? '') ?? [], field]);
    return [...groups];
}

/** An option can be a value, or an object with its text. */
export const toOptions = (options: unknown[] = []): { value: string; text: string }[] => options.map(option => {
    const { value, label } = typeof option === 'object' && option !== null ? option as { value?: unknown; label?: unknown } : { value: option, label: option };
    return { value: String(value), text: String(label ?? value) };
});

/** A field of the adapter can have the same name as one of ThorMail. */
export const inputName = (field: AdapterField): string => `field:${field.name}`;

/** What is saved and is not in the form stays: a newer version of the adapter can need it again. */
export function readCredentials(fields: AdapterField[], values: Record<string, string>, saved: Record<string, unknown>): Record<string, unknown> {
    const credentials = { ...saved };
    for (const field of fields) {
        const value = values[inputName(field)]?.trim() ?? '';
        if (field.type === 'boolean') credentials[field.name] = value === 'on';
        else if (value === '') delete credentials[field.name];
        else credentials[field.name] = field.type === 'number' ? Number(value) : value;
    }
    return credentials;
}

export type Header = [name: string, value: string];

/** The headers are saved as a text with JSON. */
export function parseHeaders(saved: unknown): Header[] {
    try {
        const headers: unknown = typeof saved === 'string' ? JSON.parse(saved) : saved;
        return typeof headers === 'object' && headers !== null ? Object.entries(headers).map(([name, value]) => [name, String(value)]) : [];
    } catch {
        return [];
    }
}

/** Empty when there are none. */
export function formatHeaders(headers: Header[]): string {
    const named = headers.map(([name, value]): Header => [name.trim(), value]).filter(([name]) => name);
    return named.length > 0 ? JSON.stringify(Object.fromEntries(named)) : '';
}
