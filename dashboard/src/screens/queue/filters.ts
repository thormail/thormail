import { STATUS_GROUPS, type StatusGroup } from '../../messages/message.ts';

export const RANGES = ['today', '7d', '30d'] as const;
export type Range = typeof RANGES[number];
const PAGE_SIZE = 25;
/** The server lists the first 10,000 messages, so there are no more pages. */
const MAX_PAGE = 400;

export interface Filters {
    range: Range;
    /** Without it, all. */
    group: StatusGroup | undefined;
    page: number;
}

/** The filters are in the address, so a view can be shared and the back button works. */
export function parseFilters(address: URLSearchParams): Filters {
    const group = address.get('status') ?? '';
    return {
        range: RANGES.find(name => name === address.get('range')) ?? 'today',
        group: Object.hasOwn(STATUS_GROUPS, group) ? group as StatusGroup : undefined,
        page: Math.min(MAX_PAGE, Math.max(1, Math.trunc(Number(address.get('page'))) || 1))
    };
}

/** Another filter starts in the first page again. */
export function formatFilters(filters: Filters, change: Partial<Filters>): Record<string, string> {
    const { range, group, page } = { ...filters, page: 1, ...change };
    return { ...range !== 'today' && { range }, ...group && { status: group }, ...page > 1 && { page: String(page) } };
}

/** What the server needs for the list. */
/** The search is not in the address: it is often an address or a name of a person. */
export const toQuery = ({ range, group, page }: Filters, search: string) =>
    ({ range, page, limit: PAGE_SIZE, status: group && STATUS_GROUPS[group].join(), search: search || undefined });
