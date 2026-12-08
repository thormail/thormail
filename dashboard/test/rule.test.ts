import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanCondition, createExample, findKind, moveRule, shareOut } from '../src/adapters/rule.ts';

const weights = (...list: number[]) => list.map((priority, index) => ({ adapter: String(index), priority }));

test('each adapter has its part of the messages', () => {
    assert.deepEqual(shareOut(weights(30, 10)), [75, 25]);
    assert.deepEqual(shareOut(weights(0, 0)), [50, 50]);
    assert.deepEqual(shareOut(weights(5, -5)), [100, 0]);
});

test('a rule moves one place, and never out of the list', () => {
    const rules = ['a', 'b', 'c'].map(id => ({ id }));
    assert.deepEqual([moveRule(rules, 2, -1), moveRule(rules, 0, 1)], [['a', 'c', 'b'], ['b', 'a', 'c']]);
    assert.deepEqual([moveRule(rules, 0, -1), moveRule(rules, 2, 1), moveRule([], 0, 1)], [['a', 'b', 'c'], ['a', 'b', 'c'], []]);
});

test('an example has the field in its place', () => {
    assert.deepEqual(createExample('to', 'a@b.c'), { to: 'a@b.c' });
    assert.deepEqual(createExample('data.user.country', 'CO'), { data: { user: { country: 'CO' } } });
});

test('a saved rule opens in its simple form, or in the free one', () => {
    const kinds = [['to', 'domain'], ['to', 'exact'], ['subject', 'contains'], ['subject', 'domain'], ['data.country', 'exact']] as const;
    assert.deepEqual(kinds.map(([field_path, match_type]) => findKind({ field_path, match_type })), ['domain', 'person', 'subject', 'other', 'other']);
});

test('a domain works as people write it, and the other values stay as they are', () => {
    const clean = (match_type: string, match_value: string) => cleanCondition({ field_path: 'to', match_type, match_value }).match_value;
    assert.deepEqual(['gmail.com', ' @gmail.com ', 'ana@gmail.com'].map(value => clean('domain', value)), ['gmail.com', 'gmail.com', 'gmail.com']);
    assert.deepEqual([clean('suffix', '@gmail.com'), clean('prefix', 'No ')], ['@gmail.com', 'No ']);
});
