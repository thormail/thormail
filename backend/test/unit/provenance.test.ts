import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isOfficialRepository, sourceRepository } from '../../src/adapters/provenance.ts';

const statement = (repository: unknown) => Buffer.from(JSON.stringify({
    predicate: { buildDefinition: { externalParameters: { workflow: { repository, path: '.github/workflows/release.yml' } } } }
})).toString('base64');
const answer = (...attestations: unknown[]) => ({ attestations });
const provenance = (payload: string) => ({ predicateType: 'https://slsa.dev/provenance/v1', bundle: { dsseEnvelope: { payload } } });

test('the repository comes from the SLSA provenance, not from other statements', () => {
    const publish = { predicateType: 'https://github.com/npm/attestation/tree/main/specs/publish/v0.1', bundle: { dsseEnvelope: { payload: statement('https://github.com/other/repo') } } };
    assert.equal(sourceRepository(answer(publish, provenance(statement('https://github.com/thormail/thormail-ecosystem')))), 'https://github.com/thormail/thormail-ecosystem');
});

test('an answer that is not a readable provenance gives no repository', () => {
    for (const wrong of [undefined, null, 'text', {}, answer(), answer(null), answer(provenance('not base64 json')), answer(provenance(statement(42)))]) {
        assert.equal(sourceRepository(wrong), undefined, JSON.stringify(wrong));
    }
});

test('only the official repository counts, without minding the case or a final .git', () => {
    for (const repository of ['https://github.com/thormail/thormail-ecosystem', 'https://github.com/ThorMail/Thormail-Ecosystem.git']) assert.equal(isOfficialRepository(repository), true);
    for (const repository of [undefined, 'https://github.com/someone/thormail-ecosystem', 'https://github.com/thormail/thormail-ecosystem-fork', 'https://gitlab.com/thormail/thormail-ecosystem']) {
        assert.equal(isOfficialRepository(repository), false, repository);
    }
});
