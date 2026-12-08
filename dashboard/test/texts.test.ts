import assert from 'node:assert/strict';
import { test } from 'node:test';
import { en } from '../src/i18n/en.ts';
import { es } from '../src/i18n/es.ts';

const MAX_SUBTITLE_WORDS = 10;

test('titles and subtitles are direct: no text of the dashboard is a question', () => {
    for (const texts of [en, es]) assert.deepEqual(Object.entries(texts).filter(([, text]) => /[?¿]/.test(text)), []);
});

test('the subtitle of a card is short', () => {
    for (const texts of [en, es]) {
        const long = Object.entries(texts).filter(([key, text]) => key.endsWith('subtitle') && text.split(/\s+/).length > MAX_SUBTITLE_WORDS);
        assert.deepEqual(long, []);
    }
});
