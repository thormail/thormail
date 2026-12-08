import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseAdapter, createMatcher, readField } from '../../src/routing/rules.ts';

const CASES: [type: string, expected: string, text: string, matches: boolean][] = [
    ['exact', 'VIP', 'VIP', true], ['exact', 'VIP', 'vip', false],
    ['prefix', '+57', '+57300', true], ['suffix', '.co', 'a@b.co', true],
    ['contains', 'Invoice', 'your INVOICE', true],
    ['domain', 'Example.com', 'a@example.com', true], ['domain', 'example.com', 'a@mail.example.com', true],
    ['domain', 'example.com', 'a@badexample.com', false], ['domain', 'example.com', 'example.com', false],
    ['regex', '^a+$', 'aaa', true], ['regex', '^a+$', 'ab', false]
];
for (const [type, expected, text, matches] of CASES) {
    test(`${type} "${expected}" ${matches ? 'matches' : 'does not match'} "${text}"`, () => {
        assert.equal(createMatcher(type, expected)(text), matches);
    });
}

test('only the fields of the message can be read', () => {
    assert.equal(readField({ data: { user: { country: 'CO' } } }, 'data.user.country'), 'CO');
    assert.equal(readField({ data: {} }, 'data.constructor.name'), undefined);
    assert.equal(readField({ data: null }, 'data.user'), undefined);
});

test('the first rule with an active adapter wins, and the weights share the messages', () => {
    const always = createMatcher('contains', '');
    const rules = [
        { fieldPath: 'to', matches: always, adapters: [{ adapter: 'off', priority: 100 }] },
        { fieldPath: 'to', matches: always, adapters: [{ adapter: 'a', priority: 75 }, { adapter: 'b', priority: '25' }] }
    ];
    const choose = (random: number) => chooseAdapter({ rules, message: { to: 'x' }, isActive: name => name !== 'off', random: () => random });
    assert.deepEqual([0, 0.74, 0.75, 0.99].map(choose), ['a', 'a', 'b', 'b']);
});

test('a pattern that could stop the server with one message is refused', () => {
    assert.throws(() => createMatcher('regex', '^(\\w+\\s?)*$'), /rule.unsafe_nested_repetition/);
    assert.throws(() => createMatcher('regex', '(a)\\1'), /rule.unsafe_back_reference/);
    assert.equal(createMatcher('regex', '^(info|sales)@')('sales@example.com'), true);
});
