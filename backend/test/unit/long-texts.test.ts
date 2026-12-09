import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withoutFinalSlashes } from '@thormail/shared/address';
import { isEmail } from '../../src/messages/message.ts';
import { SlowPatternError } from '../../src/routing/patterns.ts';
import { createMatcher } from '../../src/routing/rules.ts';

/** Node.js answers nobody while it checks a text. Each of these took many seconds when the time grew with the square of the length. */
const LENGTH = 200_000;
const MAX_MS = 1_000;

function assertFast(check: () => void): void {
    const start = performance.now();
    check();
    const elapsed = performance.now() - start;
    assert.ok(elapsed < MAX_MS, `It took ${Math.round(elapsed)} ms`);
}

test('a very long recipient does not stop the server', () => {
    assertFast(() => assert.equal(isEmail(`!@${'!.'.repeat(LENGTH / 2)}@`), false));
    assertFast(() => assert.equal(isEmail('@'.repeat(LENGTH)), false));
    assertFast(() => assert.equal(isEmail(`a@${'b.'.repeat(LENGTH / 2)}com`), true));
});

test('a very long field does not stop the server in a rule with a pattern', () => {
    assertFast(() => assert.equal(createMatcher('regex', '\\d+$')(`${'1'.repeat(LENGTH)}x`), true, 'only the start is read'));
    assertFast(() => assert.equal(createMatcher('regex', '^(.+)@(.+)\\.(com|net)$')('.@'.repeat(LENGTH / 2)), false));
});

test('a pattern that is slow by itself is stopped, whatever it is', () => {
    for (const pattern of ['.*.*x', '.*.*.*x', `${'(a?)'.repeat(28)}${'a'.repeat(28)}`]) {
        assertFast(() => assert.throws(() => createMatcher('regex', pattern)('a'.repeat(27 + (pattern.startsWith('.') ? 5_000 : 0))), SlowPatternError, pattern));
    }
});

test('an address with very many slashes does not stop the server', () => {
    assertFast(() => assert.ok(withoutFinalSlashes(`https://a/${'/'.repeat(LENGTH)}x`).endsWith('x')));
    assert.equal(withoutFinalSlashes('https://npm.example///'), 'https://npm.example');
    assert.equal(withoutFinalSlashes('https://npm.example/a/b'), 'https://npm.example/a/b');
    assert.equal(withoutFinalSlashes('///'), '');
    assert.equal(withoutFinalSlashes(''), '');
});

const EMAILS: [text: string, isValid: boolean][] = [
    ['ana@example.com', true], ['ana+tag@mail.example.co', true], ['a@b.c', true], ['ñandú@correo.es', true], ['a@b..c', true], ['a@..c', true],
    ['', false], ['ana', false], ['@example.com', false], ['ana@', false], ['ana@example', false], ['ana@.com', false], ['ana@com.', false], ['a@..', false],
    ['ana@x@example.com', false], ['ana @example.com', false], ['ana@example.com ', false], ['ana@exa\nmple.com', false], ['ana@example.com\n', false],
    ['a@b.c,d@e.f', false], ['a@b.c@', false]
];
for (const [text, isValid] of EMAILS) {
    test(`${JSON.stringify(text)} is ${isValid ? 'an' : 'not an'} email address`, () => {
        assert.equal(isEmail(text), isValid);
        // The expression of the versions before 2.1.0: what was accepted still is.
        assert.equal(isEmail(text), /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text));
    });
}
