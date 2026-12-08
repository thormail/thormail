import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AdapterField } from '@thormail/shared/adapters/types';
import { type Adapter, formatHeaders, groupFields, inputName, listAvailable, listConfigured, nameOf, parseHeaders, readCredentials, splitFields, stateOf, toOptions } from '../src/adapters/adapter.ts';

const adapter = (change: Partial<Adapter>): Adapter => ({
    identifier: 'a:smtp', name: 'SMTP', group: 'smtp', schema: [], isConfigured: true, customName: '', credentials: {}, priority: 0,
    isActive: true, healthScore: 100, monthlyQuota: 0, quotaResetDay: 1, quotaUsage: 0, ...change
});

test('the name of the user wins, and a copy without name has its number', () => {
    assert.deepEqual([adapter({}), adapter({ identifier: 'a:smtp_3' }), adapter({ identifier: 'a:smtp_3', customName: 'Shop' })].map(nameOf), ['SMTP', 'SMTP 3', 'Shop']);
});

test('the state says why an adapter does not send', () => {
    const full = { monthlyQuota: 10, quotaUsage: 10 };
    assert.deepEqual([{}, { isActive: false, ...full }, full, { healthScore: 49 }, { quotaUsage: 5 }].map(change => stateOf(adapter(change))), ['active', 'paused', 'full', 'failing', 'active']);
});

test('the configured ones go in the order of use, and each kind is offered once', () => {
    const adapters = [
        adapter({ identifier: 'a', priority: 1 }), adapter({ identifier: 'b', priority: 9 }),
        ...['c', 'd'].map(identifier => adapter({ identifier, isConfigured: false })), adapter({ identifier: 'e', name: 'Chat', group: 'chat', isConfigured: false })
    ];
    assert.deepEqual(listConfigured(adapters).map(({ identifier }) => identifier), ['b', 'a']);
    assert.deepEqual(listAvailable(adapters).map(({ identifier }) => identifier), ['e', 'c']);
});

test('the form becomes the credentials that the adapter expects', () => {
    const fields: AdapterField[] = [['host', 'text'], ['port', 'number'], ['secure', 'boolean'], ['key', 'password'], ['priority', 'text']].map(([name = '', type = '']) => ({ name, type, label: name }));
    const values = Object.fromEntries(Object.entries({ host: ' mail ', port: '25', key: '', priority: 'x' }).map(([name, value]) => [inputName({ name, type: '', label: '' }), value]));
    assert.deepEqual(readCredentials(fields, { ...values, priority: '70' }, { key: 'old', secure: true, other: 1 }), { host: 'mail', port: 25, secure: false, priority: 'x', other: 1 });
});

test('fields, options and headers of any shape', () => {
    const fields = [['a', 'x'], ['b'], ['c', 'x']].map(([name = '', group]) => ({ name, label: '', type: 'text', ...group && { group } }));
    assert.deepEqual(groupFields(fields).map(([group, list]) => [group, list.map(({ name }) => name)]), [['x', ['a', 'c']], ['', ['b']]]);
    assert.deepEqual(toOptions(['POST', { value: 1, label: 'One' }]), [{ value: 'POST', text: 'POST' }, { value: '1', text: 'One' }]);
    assert.deepEqual(parseHeaders('{"X-Key":"1"}'), [['X-Key', '1']]);
    for (const wrong of ['{', undefined, 5, 'null']) assert.deepEqual(parseHeaders(wrong), []);
    assert.equal(formatHeaders([[' X ', 'a'], ['', 'b']]), '{"X":"a"}');
    assert.equal(formatHeaders([['', '']]), '');
});

test('the form has a part for the account and another one for the messages', () => {
    const field = (name: string, group?: string) => ({ name, label: name, type: 'text', ...group && { group } });
    const names = (fields: ReturnType<typeof field>[]) => { const { account, messages } = splitFields(fields); return [account, messages].map(list => list.map(({ name }) => name)); };
    assert.deepEqual(names([field('host', 'connection'), field('from', 'defaults'), field('body', 'payload'), field('key'), field('tag', 'settings')]), [['host', 'body', 'key'], ['from', 'tag']]);
    assert.deepEqual(names([field('from', 'defaults')]), [['from'], []]);
});
