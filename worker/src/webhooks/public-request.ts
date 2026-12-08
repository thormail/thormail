import { Resolver } from 'node:dns/promises';
import type { RequestOptions } from 'node:http';
import { request as secureRequest } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import { hostOf, isPublicAddress } from '@thormail/shared/webhook-address';

const DNS_TIMEOUT_MS = 2_000;

export interface PublicRequestOptions {
    timeoutMs: number;
    /** The next ones are only for the tests, which have no public address and no certificate. */
    resolve?: (host: string) => Promise<string[]>;
    isAllowed?: (address: string) => boolean;
    request?: typeof secureRequest;
}

/**
 * Asks the DNS servers directly. The usual way, getaddrinfo, uses one of the few threads of Node.js until it answers, so a few
 * names with a slow server would stop the rest of the worker.
 */
async function resolvePublicName(host: string): Promise<string[]> {
    const resolver = new Resolver({ timeout: DNS_TIMEOUT_MS, tries: 1 });
    const answers = await Promise.allSettled([resolver.resolve4(host), resolver.resolve6(host)]);
    return answers.flatMap(answer => answer.status === 'fulfilled' ? answer.value : []);
}

/**
 * Sends a JSON to an address that an application chose, and returns the HTTP status. The body of the answer is never read, and
 * a redirect is an answer as any other. It connects to the same IP address that it checked, so a name cannot point to
 * another place in between.
 * @throws If it does not answer in time, or it is not in the public internet.
 */
export async function postToPublic(address: string, { body, headers }: { body: string; headers: Record<string, string> }, {
    timeoutMs, resolve = resolvePublicName, isAllowed = isPublicAddress, request = secureRequest
}: PublicRequestOptions): Promise<number> {
    const signal = AbortSignal.timeout(timeoutMs);
    const url = new URL(address);
    const host = hostOf(url);
    const addresses = isIP(host) ? [host] : await withSignal(resolve(host), signal);
    if (addresses.length === 0) throw new Error('The name has no address');
    // One private address among public ones is also a way to enter.
    if (!addresses.every(isAllowed)) throw new Error('The address is not public');

    const lookup: LookupFunction = (_host, options, callback) => {
        const found = addresses.map(item => ({ address: item, family: isIP(item) }));
        if (options.all) callback(null, found);
        else callback(null, found[0]!.address, found[0]!.family);
    };
    const options: RequestOptions = {
        method: 'POST', lookup, signal, agent: false,
        headers: { ...headers, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), 'user-agent': 'ThorMail' }
    };
    return new Promise((accept, reject) => {
        const call = request(url, options, response => {
            accept(response.statusCode ?? 0);
            // Its length is not limited, and nobody needs it.
            response.destroy();
        });
        call.on('error', error => reject(signal.aborted ? new Error(`No answer in ${timeoutMs} ms`) : error));
        call.end(body);
    });
}

async function withSignal<Result>(work: Promise<Result>, signal: AbortSignal): Promise<Result> {
    const { promise, reject } = Promise.withResolvers<never>();
    const stop = () => reject(new Error('The name was not found in time'));
    signal.addEventListener('abort', stop, { once: true });
    try {
        return await Promise.race([work, promise]);
    } finally {
        signal.removeEventListener('abort', stop);
    }
}
