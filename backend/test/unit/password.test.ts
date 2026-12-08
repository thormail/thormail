import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isStrongPassword } from '../../src/auth/password.ts';

test('any symbol counts in a password', () => {
    for (const symbol of ['-', '_', '+', '=', '/', '~', ';', "'", '[', '€', '!', '.']) assert.equal(isStrongPassword(`Password1${symbol}`), true, symbol);
});

test('a password needs its length and every kind of character', () => {
    for (const password of ['Pass-1', 'password-1', 'PASSWORD-1', 'Password-x', 'Password12', 'Password 12', 'Contraseña12']) assert.equal(isStrongPassword(password), false, password);
});
