import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isPublicAddress, parseWebhookUrl } from '../src/webhook-address.ts';

test('only the addresses of the public internet are public', () => {
    for (const address of ['8.8.8.8', '1.1.1.1', '172.15.0.1', '172.32.0.1', '2606:4700:4700::1111', '2a00:1450:4003::1']) assert.equal(isPublicAddress(address), true, address);
    for (const address of [
        '127.0.0.1', '0.0.0.0', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '224.0.0.1', '255.255.255.255',
        '::1', '::', 'fe80::1', 'fd00::1', 'ff02::1', '::ffff:127.0.0.1', '::ffff:8.8.8.8', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:db8::1', '2001::1',
        'example.com', ''
    ]) assert.equal(isPublicAddress(address), false, address);
});

test('a webhook address is public, with HTTPS and without a password', () => {
    assert.equal(parseWebhookUrl('https://App.example.com/status?token=a#part'), 'https://app.example.com/status?token=a');
    assert.equal(parseWebhookUrl('https://8.8.8.8:8443/a'), 'https://8.8.8.8:8443/a');
    for (const value of [
        undefined, null, '', 3, {}, 'app.example.com', 'http://app.example.com', 'ftp://app.example.com', 'javascript:alert(1)', 'https://',
        'https://user:pass@app.example.com', 'https://user@app.example.com', 'https://localhost/a', 'https://a.localhost', 'https://localhost./a',
        'https://127.0.0.1', 'https://2130706433', 'https://0x7f.1', 'https://127.1', 'https://[::1]/a', 'https://[::ffff:10.0.0.1]/', 'https://169.254.169.254/latest',
        `https://app.example.com/${'a'.repeat(2_048)}`, `https://app.example.com/${'ñ'.repeat(1_000)}`
    ]) assert.equal(parseWebhookUrl(value), undefined, String(value).slice(0, 60));
});
