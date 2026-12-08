import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findPatternRisk } from '../src/safe-pattern.ts';

test('the patterns that can take minutes with one text are found', () => {
    for (const pattern of ['^(\\w+\\s?)*$', '(a+)+b', '(a|ab)*c', '(x*){2,}', '((ab)*)+', '(?:a|b+)+$']) assert.equal(findPatternRisk(pattern), 'nested_repetition', pattern);
    for (const pattern of ['(a)\\1', '(?<x>a)\\k<x>']) assert.equal(findPatternRisk(pattern), 'back_reference', pattern);
});

test('the usual patterns are safe', () => {
    for (const pattern of ['^[a-z0-9._%+-]+@example\\.com$', '^(info|sales)@', '\\d{4,}', '(vip)+', '(a|b)?c', '[(a+)+]', '\\(a+\\)+', '^order-[0-9]+$', '(?=.*urgent)']) {
        assert.equal(findPatternRisk(pattern), undefined, pattern);
    }
});
