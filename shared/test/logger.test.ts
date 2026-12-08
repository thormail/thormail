import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLogger } from '../src/logger.ts';

test('a line is JSON, has the error and never has secrets, at any depth', () => {
    const lines: string[] = [];
    const logger = createLogger({ service: 'test', level: 'info', write: line => { lines.push(line); } });
    logger.debug('hidden');
    logger.error('Failed', {
        error: new Error('outer', { cause: new Error('inner') }),
        config: { host: 'h', auth_pass: 'S3CRET', nested: [{ apiKey: 'S3CRET', token: 'S3CRET' }] }, DB_PASSWORD: 'S3CRET'
    });
    assert.equal(lines.length, 1);
    const entry = JSON.parse(lines[0] ?? '');
    assert.equal(entry.level, 'error');
    assert.equal(entry.error.cause.message, 'inner');
    assert.equal(entry.config.host, 'h');
    assert.doesNotMatch(lines[0] ?? '', /S3CRET/);
});
