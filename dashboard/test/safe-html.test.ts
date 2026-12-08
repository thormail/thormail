import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasRemoteContent, isHtml, toSafePage } from '../src/messages/safe-html.ts';

test('HTML is different from a text with signs', () => {
    for (const html of ['<p>Hi</p>', 'Hi<br>you', '<!DOCTYPE html>', '<!-- x -->']) assert.equal(isHtml(html), true, html);
    for (const text of ['Hi', '3 < 5 > 2', 'I <3 you']) assert.equal(isHtml(text), false, text);
});

test('only what loads by itself is remote content', () => {
    for (const html of ['<img src="https://x.com/a.png">', '<img src=//x.com/a>', '<td background="http://x.com/a">', '<p style="background:url(https://x.com/a)">']) {
        assert.equal(hasRemoteContent(html), true, html);
    }
    for (const html of ['<a href="https://x.com">x</a>', '<img src="data:image/png;base64,AA">', '<p>Hi</p>']) assert.equal(hasRemoteContent(html), false, html);
});

test('the page of a message has its policy before anything of the message', () => {
    const attack = '<script>alert(1)</script>';
    const page = toSafePage(attack, { withImages: false });
    assert.ok(page.startsWith('<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; font-src data:">'));
    assert.ok(page.endsWith(attack));
    for (const jump of ['<meta http-equiv="refresh" content="0;url=https://x.com">', '<META/http-equiv=refresh content=0>', '<me<meta>ta http-equiv="refresh">']) {
        assert.equal(toSafePage(`<p>${jump}</p>`, { withImages: false }).match(/<meta/gi)?.length, 3, jump);
    }
    const withImages = toSafePage('<p>', { withImages: true });
    assert.match(withImages, /style-src 'unsafe-inline'; img-src data: https:/);
    assert.doesNotMatch(withImages, /script-src|default-src [^']/);
});
