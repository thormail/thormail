import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attachmentsOf } from '../src/messages/attachments.ts';

test('a message without attachments has none, whatever its data is', () => {
    for (const data of [undefined, null, 'text', {}, { attachments: 'a.pdf' }, { attachments: [] }, { attachments: ['a.pdf', 3, null] }]) {
        assert.deepEqual(attachmentsOf({ data }), [], JSON.stringify(data));
    }
});

test('each attachment shows its name, its web address and the size of what came inside the request', () => {
    const attachments = attachmentsOf({
        data: {
            attachments: [
                { filename: 'invoice.pdf', href: 'https://files.example.com/a/invoice.pdf' },
                { path: 'https://files.example.com/terms%20of%20use.pdf' },
                { filename: 'note.txt', content: 'Hello' },
                { filename: 'logo.png', content: 'aGVsbG8gd29ybGQ=', encoding: 'base64' },
                { filename: 'secret', path: '/etc/passwd' },
                { href: 'javascript:alert(1)' }
            ]
        }
    });
    assert.deepEqual(attachments, [
        { name: 'invoice.pdf', address: 'https://files.example.com/a/invoice.pdf', bytes: undefined },
        { name: 'terms of use.pdf', address: 'https://files.example.com/terms%20of%20use.pdf', bytes: undefined },
        { name: 'note.txt', address: undefined, bytes: 5 },
        { name: 'logo.png', address: undefined, bytes: 11 },
        { name: 'secret', address: undefined, bytes: undefined },
        { name: '', address: undefined, bytes: undefined }
    ]);
});
