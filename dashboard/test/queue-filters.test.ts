import assert from 'node:assert/strict';
import { test } from 'node:test';
import { actionFor, groupOf } from '../src/messages/message.ts';
import { formatFilters, parseFilters, toQuery } from '../src/screens/queue/filters.ts';

const parse = (address: string) => parseFilters(new URLSearchParams(address));

test('an address with wrong filters shows everything of today', () => {
    for (const address of ['', 'range=x&status=toString&page=-4', 'page=abc']) {
        assert.deepEqual(parse(address), { range: 'today', group: undefined, page: 1 }, address);
    }
});

test('the filters return from the address as they were, and another filter starts in the first page', () => {
    const filters = { range: '7d', group: 'bounced', page: 3 } as const;
    assert.deepEqual(parse(new URLSearchParams(formatFilters(filters, { page: 3 })).toString()), filters);
    assert.deepEqual(formatFilters(filters, { group: undefined }), { range: '7d' });
    assert.deepEqual(toQuery(filters, 'ana'), { range: '7d', page: 3, limit: 25, status: 'bounced,rejected,complained', search: 'ana' });
    assert.equal(toQuery(filters, '').search, undefined, 'the search never goes to the address, only to the server');
});

test('each status has a group and at most one action', () => {
    assert.deepEqual(['completed', 'opened', 'rejected', 'pending', 'new'].map(groupOf), ['success', 'success', 'bounced', 'pending', 'new']);
    assert.deepEqual(['failed', 'discarded', 'processing', 'pending', 'completed', 'complained'].map(actionFor), ['retry', 'retry', 'release', 'discard', undefined, undefined]);
});

test('a page number that the server cannot have is the last one it lists', () => {
    for (const page of ['Infinity', '99999999']) assert.equal(parseFilters(new URLSearchParams({ page })).page, 400, page);
});
