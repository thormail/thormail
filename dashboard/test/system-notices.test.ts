import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findNotices } from '../src/shell/system-notices.ts';

test('the bell only says what is missing, and nothing while the data arrives', () => {
    const names = (state: Parameters<typeof findNotices>[0]) => findNotices(state).map(({ name }) => name);
    assert.deepEqual(names({ workers: undefined, adapters: undefined, settings: undefined }), []);
    assert.deepEqual(names({ workers: [], adapters: [{ isConfigured: true, isActive: false }], settings: {} }), ['no_workers', 'no_adapters', 'no_sender']);
    assert.deepEqual(names({ workers: [{}], adapters: [{ isConfigured: true, isActive: true }], settings: { transactional_workspace_id: 'w' } }), []);
});
